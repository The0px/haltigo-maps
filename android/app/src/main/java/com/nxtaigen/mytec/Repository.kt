package com.nxtaigen.mytec

import android.app.Application
import androidx.core.content.edit
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.AtomicFile
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

const val ORIGIN = "https://mytec.nxtaigen.com"

class MyTec : Application() {
    val repository by lazy { Repository(this) }
}
val Context.repo: Repository get() = (applicationContext as MyTec).repository
val Context.prefs get() = getSharedPreferences("preferences", Context.MODE_PRIVATE)

enum class Connection { LOCAL, CONNECTING, OFFLINE, ONLINE, LIMITED }

private fun readPublic(path: String, limit: Int): ByteArray {
    require(path.startsWith("/") && !path.startsWith("//"))
    val url = ORIGIN + path
    val connection = URL(url).openConnection() as HttpsURLConnection
    try {
        connection.instanceFollowRedirects = false
        connection.connectTimeout = 6500
        connection.readTimeout = 8000
        connection.useCaches = false
        connection.setRequestProperty("Accept", "application/json")
        if (connection.responseCode != 200 || connection.contentType?.startsWith("application/json") != true) throw IOException()
        return connection.inputStream.use { input ->
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(16384)
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                if (n + output.size() > limit) throw IOException()
                output.write(buffer, 0, n)
            }
            output.toByteArray()
        }
    } finally { connection.disconnect() }
}

class Repository(private val app: Application) {
    private val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val cache = AtomicFile(File(app.noBackupFilesDir, "network.gz"))
    private val listeners = mutableSetOf<() -> Unit>()
    private var revision = ""
    private var inFlight = false
    private var due = 0L
    private val prefs = app.prefs
    private val geom by lazy { localJson("geometry.json") }
    var timetable: Timetable? = null
        private set
    var loadingError = false
        private set
    var live = Live()
        private set
    var connection = Connection.LOCAL
        private set
    var latest = runCatching { Update(prefs.getInt("code", 0), prefs.getString("version", "")!!) }.getOrNull()
        private set
    var checking = false
        private set
    var checkMessage: String? = null
        private set
    val available get() = latest?.takeIf { it.code > BuildConfig.VERSION_CODE }

    init { load() }

    fun observe(listener: () -> Unit) { listeners.add(listener) }
    fun remove(listener: () -> Unit) { listeners.remove(listener) }
    private fun emit() = listeners.toList().forEach { it() }

    private fun localJson(name: String) = app.assets.open(name).bufferedReader().use { JSONObject(it.readText()) }
    private fun bundledSchedule() = app.assets.open("metro.json").use { it.readBytes() }
    @Synchronized private fun localSchedule(): Timetable {
        cachedSchedule?.let { return it }
        val bundled = bundledSchedule()
        val raw = JSONObject(bundled.toString(Charsets.UTF_8))
        val cached = runCatching {
            val bytes = GZIPInputStream(cache.openRead()).use { it.readBytes() }
            val json = JSONObject(bytes.toString(Charsets.UTF_8))
            if (json.getLong("published") > raw.getLong("published"))
                Timetable(json, geom).also { networkBytes = bytes }
            else null
        }.getOrNull()
        val data = cached ?: Timetable(raw, geom).also { networkBytes = bundled }
        cachedSchedule = data
        return data
    }

    private fun load() {
        worker.execute {
            val result = runCatching { localSchedule() }
            main.post {
                if ((result.getOrNull()?.published ?: 0L) >= (timetable?.published ?: 0L)) timetable = result.getOrNull()
                loadingError = timetable == null
                emit()
            }
        }
    }

    @Volatile private var networkBytes: ByteArray? = null
    @Volatile private var cachedSchedule: Timetable? = null

    // Called on the WebView I/O thread. The first draw never waits on the radio.
    // Once the live feed advertises a newer revision both clients use one copy.
    fun scheduleBytes(published: Long): ByteArray {
        // On first install the signed timetable is the only local revision.
        // Serve it without blocking WebView behind the native routing index.
        if (published == 0L && networkBytes == null && !cache.baseFile.isFile) return bundledSchedule()
        if (networkBytes == null) runCatching { localSchedule() }
        if (published > (cachedSchedule?.published ?: 0L)) {
            val result = network(published)
            main.post {
                if (result.published > (timetable?.published ?: 0L)) {
                    timetable = result
                    loadingError = false
                    emit()
                }
            }
        }
        return networkBytes ?: bundledSchedule()
    }

    @Synchronized private fun network(revision: Long): Timetable {
        cachedSchedule?.takeIf { it.published >= revision }?.let { return it }
        val bytes = readPublic("/api/network", 12_000_000)
        val result = Timetable(JSONObject(bytes.toString(Charsets.UTF_8)), geom)
        require(result.published >= revision)
        val stream = cache.startWrite()
        try {
            val zip = GZIPOutputStream(stream)
            zip.write(bytes)
            zip.finish()
            cache.finishWrite(stream)
        } catch (e: Exception) {
            cache.failWrite(stream)
            throw e
        }
        networkBytes = bytes
        cachedSchedule = result
        return result
    }

    // One throttled request shared by the activity and location service. No route or position is sent.
    fun refresh(force: Boolean = false) {
        if (inFlight || (!force && SystemClock.elapsedRealtime() < due)) return
        inFlight = true
        if (connection == Connection.LOCAL) connection = Connection.CONNECTING
        val path = if (revision.isEmpty()) "/api/live" else "/api/live?revision=" + URLEncoder.encode(revision, "UTF-8")
        val publication = timetable?.published ?: 0L
        worker.execute {
            try {
                val json = JSONObject(readPublic(path, 8_000_000).toString(Charsets.UTF_8))
                val snapshot = if (json.has("vehicles")) Live(json) else null
                val published = json.getLong("published")
                val next = json.optLong("nextPollMs", 20000L).coerceIn(5000L, 60000L)
                val limited = json.optJSONObject("polling")?.has("paused") == true ||
                    json.optJSONObject("vehicles")?.has("error") == true
                val newData = if (published > publication) runCatching { network(published) }.getOrNull() else null
                main.post {
                    if (newData != null) {
                        timetable = newData
                        loadingError = false
                    }
                    if (snapshot != null) {
                        live = snapshot
                        revision = json.optString("revision")
                    }
                    due = SystemClock.elapsedRealtime() + next
                    connection = if (limited) Connection.LIMITED else Connection.ONLINE
                    inFlight = false
                    emit()
                }
            } catch (e: Exception) {
                main.post {
                    inFlight = false
                    connection = Connection.OFFLINE
                    due = SystemClock.elapsedRealtime() + 20000L
                    revision = ""
                    emit()
                }
            }
        }
    }

    fun checkVersion(force: Boolean) {
        if (checking || (!force && now() - prefs.getLong("checked", 0) in 0..21600L)) return
        checking = true
        checkMessage = null
        emit()
        worker.execute {
            val candidate = runCatching {
                val json = JSONObject(readPublic("/api/android", 1024).toString(Charsets.UTF_8))
                val version = json.getString("version")
                Update.fromUrl(Update.RELEASES + "/tag/android-v" + version)
                    ?.takeIf { it.version == version && it.code == json.getInt("code") }
            }.getOrNull()
            main.post { checked(candidate) }
        }
    }

    private fun checked(value: Update?) {
        checking = false
        if (value != null && value.code >= (latest?.code ?: 0)) {
            latest = value
            prefs.edit {
                putInt("code", value.code)
                putString("version", value.version)
                putLong("checked", now())
            }
        }
        checkMessage = when {
            value == null -> "Vérification indisponible. Réessaie quand tu seras connecté à Internet."
            available != null -> "Version ${available?.version} disponible sur GitHub."
            else -> "Tu utilises la dernière version."
        }
        emit()
    }
}
