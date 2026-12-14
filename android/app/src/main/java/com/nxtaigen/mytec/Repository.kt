package com.nxtaigen.mytec

import android.app.Application
import androidx.core.content.edit
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.AtomicFile
import android.webkit.CookieManager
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
const val ACCESS_HOST = "nxtaigen.cloudflareaccess.com"

class MyTec : Application() {
    val repository by lazy { Repository(this) }
}
val Context.repo: Repository get() = (applicationContext as MyTec).repository
val Context.prefs get() = getSharedPreferences("preferences", Context.MODE_PRIVATE)

enum class Connection { LOCAL, CONNECTING, ACCESS, OFFLINE, ONLINE, LIMITED }

private class LoginRequired : IOException()

private fun readPrivate(path: String, limit: Int): ByteArray {
    require(path.startsWith("/") && !path.startsWith("//"))
    val url = ORIGIN + path
    val session = CookieManager.getInstance().getCookie(url)
        ?.split(';')?.map { it.trim() }?.firstOrNull { it.startsWith("CF_Authorization=") }
        ?: throw LoginRequired()
    val connection = URL(url).openConnection() as HttpsURLConnection
    try {
        connection.instanceFollowRedirects = false
        connection.connectTimeout = 6500
        connection.readTimeout = 8000
        connection.useCaches = false
        connection.setRequestProperty("Cookie", session)
        connection.setRequestProperty("Accept", "application/json")
        if (connection.responseCode in 300..399 || connection.responseCode in listOf(401, 403)) throw LoginRequired()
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
    private fun load() {
        worker.execute {
            val result = runCatching {
                val bundled = localJson("metro.json")
                val cached = runCatching {
                    val raw = GZIPInputStream(cache.openRead()).bufferedReader().use { JSONObject(it.readText()) }
                    if (raw.getLong("published") > bundled.getLong("published")) Timetable(raw, geom) else null
                }.getOrNull()
                cached ?: Timetable(bundled, geom)
            }
            main.post {
                timetable = result.getOrNull()
                loadingError = result.isFailure
                emit()
            }
        }
    }

    private fun network(revision: Long): Timetable {
        val bytes = readPrivate("/api/network", 12_000_000)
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
                val json = JSONObject(readPrivate(path, 8_000_000).toString(Charsets.UTF_8))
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
                    connection = if (e is LoginRequired) Connection.ACCESS else Connection.OFFLINE
                    due = SystemClock.elapsedRealtime() + if (e is LoginRequired) 60000L else 20000L
                    revision = ""
                    emit()
                }
            }
        }
    }

    fun checking() {
        checking = true
        checkMessage = null
        emit()
    }

    fun checked(value: Update?) {
        checking = false
        if (value != null) {
            latest = value
            prefs.edit {
                putInt("code", value.code)
                putString("version", value.version)
                putLong("checked", now())
            }
        }
        checkMessage = when {
            value == null -> "Version privée inaccessible. Vérifie ta connexion GitHub dans Carte 3D ou ouvre GitHub."
            available != null -> "Version ${value.version} disponible sur GitHub."
            else -> "Tu utilises la dernière version."
        }
        emit()
    }
}
