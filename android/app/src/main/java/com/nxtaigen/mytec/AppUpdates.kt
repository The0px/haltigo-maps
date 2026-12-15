package com.nxtaigen.mytec

import android.app.Application
import android.content.ClipData
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.core.content.FileProvider
import androidx.core.content.edit
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.CancellationException
import java.util.concurrent.Executors
import org.json.JSONObject

// Keep a manual check perceptible even when the version endpoint replies
// in a single frame. Automatic checks never keep the screen waiting.
internal fun checkFeedbackDelay(manual: Boolean, elapsedMs: Long): Long =
    if (manual) (800L - elapsedMs).coerceIn(0L, 800L) else 0L

class UpdateProvider : FileProvider()

private fun PackageInfo.identity(): ApkIdentity {
    val certificate = requireNotNull(signingInfo?.apkContentsSigners?.singleOrNull())
    val signer = MessageDigest.getInstance("SHA-256").digest(certificate.toByteArray()).hexDigest()
    return ApkIdentity(packageName, longVersionCode, requireNotNull(versionName), signer)
}

@Suppress("DEPRECATION")
private fun Application.verify(update: Update, file: File): Boolean {
    val flags = PackageManager.GET_SIGNING_CERTIFICATES
    val current = packageManager.getPackageInfo(packageName, flags).identity()
    val archive = packageManager.getPackageArchiveInfo(file.absolutePath, flags) ?: return false
    return update.matches(current, archive.identity())
}

// This queue is independent of timetable and live position requests. It belongs to the
// application so closing the sheet or visiting Android settings does not lose a download.
class AppUpdates(private val app: Application) {
    private enum class Phase { IDLE, CHECKING, DOWNLOADING, VERIFYING, READY }

    private val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val listeners = mutableSetOf<() -> Unit>()
    private val prefs = app.prefs
    private val store = ApkStore(app.cacheDir) { update, file -> app.verify(update, file) }
    private var latest = runCatching { Update(prefs.getInt("code", 0), prefs.getString("version", "")!!) }.getOrNull()
    private val available get() = latest?.takeIf { it.code > BuildConfig.VERSION_CODE && !BuildConfig.DEBUG }
    private var loaded = false
    private var phase = Phase.IDLE
    private var ready: File? = null
    private var progress: Int? = null
    // The last result remains visible when the language changes.
    private fun localized(key: String): () -> String = { tr(key) }
    private var message: (() -> String)? = null
    @Volatile private var generation = 0

    fun observe(listener: () -> Unit) { listeners.add(listener) }
    fun remove(listener: () -> Unit) { listeners.remove(listener) }

    fun needsPermission() = phase == Phase.READY && TripSession.plan == null && !canInstall()

    private fun canInstall() = runCatching { app.packageManager.canRequestPackageInstalls() }.getOrDefault(false)

    fun state(): JSONObject = JSONObject()
        .put("phase", phase.name).put("version", available?.version)
        .put("percent", progress).put("message", message?.invoke())
        .put("permitted", phase == Phase.READY && canInstall())

    private fun emit(next: Phase, text: (() -> String)? = null, percent: Int? = null) {
        phase = next
        message = text
        progress = percent
        listeners.toList().forEach { it() }
    }

    fun check(force: Boolean) {
        if (phase != Phase.IDLE && phase != Phase.READY) return
        if (BuildConfig.DEBUG) {
            emit(Phase.IDLE, localized("Les mises à jour sont réservées à la version officielle de Haltigo Maps."))
            return
        }
        val refresh = force || now() - prefs.getLong("checked", 0) !in 0..21600L
        // Android can reclaim the APK while the activity is in the background,
        // even if the cached version number is still fresh.
        val hadFile = ready != null
        if (loaded && !refresh && !hadFile) return
        val previous = latest
        val started = SystemClock.elapsedRealtime()
        emit(if (!refresh && hadFile) Phase.VERIFYING else Phase.CHECKING)
        worker.execute {
            val candidate = if (!refresh) previous else runCatching {
                val json = JSONObject(readPublic("/api/android", 1024).toString(Charsets.UTF_8))
                Update(json.get("code") as Int, json.getString("version")).also {
                    require(it.code >= (previous?.code ?: 0))
                }
            }.getOrNull()
            val current = candidate ?: previous
            val file = store.restore(current?.takeIf { it.code > BuildConfig.VERSION_CODE })
            main.postDelayed({
                loaded = true
                latest = current
                ready = file
                if (refresh && candidate != null) prefs.edit {
                    putInt("code", candidate.code)
                    putString("version", candidate.version)
                    putLong("checked", now())
                }
                val status = when {
                    file != null -> null
                    hadFile && current == previous -> localized("Le fichier n’est plus disponible. Télécharge-le à nouveau.")
                    candidate == null -> localized("Vérification indisponible. Vérifie ta connexion et réessaie.")
                    available == null -> localized("Tu utilises la dernière version.")
                    else -> null
                }
                emit(if (file != null) Phase.READY else Phase.IDLE, status)
            }, checkFeedbackDelay(force, SystemClock.elapsedRealtime() - started))
        }
    }

    fun download() {
        val update = available ?: return
        if (phase != Phase.IDLE) return
        val ticket = ++generation
        emit(Phase.DOWNLOADING)
        worker.execute {
            var nextReport = 0L
            val result = runCatching {
                store.download(update, { bytes, length ->
                    if (ticket != generation) throw CancellationException()
                    val time = SystemClock.elapsedRealtime()
                    if (length > 0 && time >= nextReport) {
                        nextReport = time + 250
                        val percent = (100 * bytes / length).toInt()
                        main.post { if (ticket == generation) emit(Phase.DOWNLOADING, percent = percent) }
                    }
                }, {
                    if (ticket != generation) throw CancellationException()
                    main.post { if (ticket == generation) emit(Phase.VERIFYING) }
                })
            }
            main.post {
                if (ticket != generation) return@post
                ready = result.getOrNull()
                when (result.exceptionOrNull()) {
                    null -> emit(Phase.READY)
                    is IOException -> emit(Phase.IDLE, localized("Téléchargement interrompu. Vérifie ta connexion et l’espace disponible."))
                    else -> emit(Phase.IDLE, localized("Le fichier reçu n’a pas pu être vérifié. Télécharge-le à nouveau."))
                }
            }
        }
    }

    fun cancel() {
        if (phase != Phase.DOWNLOADING) return
        generation++
        // A tap may race the final rename before the main thread displays VERIFYING.
        // Discard that result on the same queue, before any subsequent retry.
        worker.execute { store.restore(null) }
        emit(Phase.IDLE, localized("Téléchargement annulé."))
    }

    @Suppress("DEPRECATION")
    private fun installer(file: File): Intent {
        val uri = FileProvider.getUriForFile(app, app.packageName + ".updates", file)
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        intent.clipData = ClipData.newRawUri("Haltigo Maps", uri)
        val flags = PackageManager.MATCH_DEFAULT_ONLY or PackageManager.MATCH_SYSTEM_ONLY
        val handler = app.packageManager.queryIntentActivities(intent, flags).firstOrNull {
            it.activityInfo.exported
        }?.activityInfo ?: throw IllegalStateException()
        return intent.setComponent(ComponentName(handler.packageName, handler.name))
    }

    fun install(open: (Intent) -> Unit) {
        val update = available ?: return
        val file = ready ?: return
        if (phase != Phase.READY || TripSession.plan != null || !canInstall()) return
        emit(Phase.VERIFYING)
        worker.execute {
            val valid = runCatching { store.valid(update, file) }.getOrDefault(false)
            if (!valid) file.delete()
            val request = if (valid) runCatching { installer(file) }.getOrNull() else null
            main.post {
                if (!valid) {
                    ready = null
                    emit(Phase.IDLE, localized("Le fichier est absent ou invalide. Télécharge-le à nouveau."))
                } else if (request == null) {
                    emit(Phase.READY, localized("L’installateur Android est indisponible sur ce téléphone."))
                } else {
                    emit(Phase.READY)
                    if (TripSession.plan == null && canInstall()) open(request)
                }
            }
        }
    }
}
