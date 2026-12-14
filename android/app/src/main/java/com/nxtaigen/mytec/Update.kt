package com.nxtaigen.mytec

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.URI
import java.net.URL
import java.security.MessageDigest
import javax.net.ssl.HttpsURLConnection

// The server announces a version, never a URL, filename or installer argument.
data class Update(val code: Int, val version: String) {
    init {
        require(version.matches(Regex("(0|[1-9][0-9]{0,3})([.](0|[1-9][0-9]{0,2})){2}")))
        val (major, minor, patch) = version.split('.').map { it.toLong() }
        require(code in 1..2100000000 && code.toLong() == major * 1000000 + minor * 1000 + patch)
    }

    val name get() = "Haltigo-Maps-$version.apk"
    val url get() = "https://github.com/The0px/haltigo-maps/releases/download/android-v$version/$name"

    fun checksum(text: String): String {
        val hash = text.take(64)
        require(hash.matches(Regex("[a-f0-9]{64}")) && text.removeSuffix("\n").removeSuffix("\r") == "$hash  $name")
        return hash
    }

    fun matches(installed: ApkIdentity, candidate: ApkIdentity): Boolean =
        installed.id == "com.nxtaigen.mytec" && candidate.id == installed.id &&
            installed.code < code && candidate.code == code.toLong() && candidate.version == version &&
            installed.signer.isNotEmpty() && installed.signer == candidate.signer
}

data class ApkIdentity(val id: String, val code: Long, val version: String, val signer: String)

internal fun githubAsset(location: String): URL {
    val uri = URI(location)
    require(uri.scheme == "https" && uri.rawAuthority in setOf("release-assets.githubusercontent.com", "objects.githubusercontent.com"))
    require(uri.fragment == null && uri.rawPath.matches(Regex("/github-production-release-asset/1494289446/[a-zA-Z0-9-]+")))
    return uri.toURL()
}

internal fun interface AssetReader {
    fun read(url: String, consume: (InputStream, Long) -> Unit)
}

private object Github : AssetReader {
    override fun read(url: String, consume: (InputStream, Long) -> Unit) {
        var target = URL(url)
        // Do not forward cookies, API credentials or redirects to another repository.
        for (hop in 0..1) {
            val connection = target.openConnection() as HttpsURLConnection
            try {
                connection.instanceFollowRedirects = false
                connection.connectTimeout = 12_000
                connection.readTimeout = 20_000
                connection.useCaches = false
                connection.setRequestProperty("Accept-Encoding", "identity")
                connection.setRequestProperty("Accept", "application/octet-stream")
                when (connection.responseCode) {
                    200 -> {
                        connection.inputStream.use { consume(it, connection.contentLengthLong) }
                        return
                    }
                    301, 302, 303, 307, 308 -> {
                        require(hop == 0)
                        target = githubAsset(requireNotNull(connection.getHeaderField("Location")))
                    }
                    else -> throw IOException()
                }
            } finally { connection.disconnect() }
        }
        throw IOException()
    }
}

internal fun ByteArray.hexDigest() = joinToString("") { (it.toInt() and 255).toString(16).padStart(2, '0') }

private const val MAX_APK = 64L * 1024 * 1024

private fun copyChecked(input: InputStream, output: OutputStream?, length: Long, limit: Long,
                        progress: (Long, Long) -> Unit): String {
    require(length == -1L || length in 1..limit)
    val digest = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(64 * 1024)
    var count = 0L
    while (true) {
        val n = input.read(buffer)
        if (n < 0) break
        count += n
        require(count <= limit && (length < 0 || count <= length))
        progress(count, length)
        digest.update(buffer, 0, n)
        output?.write(buffer, 0, n)
    }
    require(count > 0 && (length < 0 || length == count))
    return digest.digest().hexDigest()
}

// Only fully verified packages reach the directory exposed by the private FileProvider.
// The digest in the filename lets a later process validate a completed transfer offline.
internal class ApkStore(
    cache: File,
    private val reader: AssetReader = Github,
    private val verify: (Update, File) -> Boolean,
) {
    private val directory = File(cache, "updates")
    private val partial = File(cache, "mytec-pending.apk")

    fun restore(update: Update?): File? {
        partial.delete()
        var result: File? = null
        directory.listFiles()?.forEach { file ->
            val usable = update != null && result == null && file.name.endsWith("-" + update.name) &&
                runCatching { valid(update, file) }.getOrDefault(false)
            if (usable) result = file else file.delete()
        }
        return result
    }

    fun valid(update: Update, file: File): Boolean {
        if (file.parentFile != directory || !file.isFile || file.length() !in 1..MAX_APK) return false
        val digest = file.inputStream().use { copyChecked(it, null, file.length(), MAX_APK) { _, _ -> } }
        return file.name == "$digest-" + update.name && verify(update, file)
    }

    fun download(update: Update, progress: (Long, Long) -> Unit, verifying: () -> Unit): File {
        try {
            val checksum = ByteArrayOutputStream()
            reader.read(update.url + ".sha256") { stream, length ->
                copyChecked(stream, checksum, length, 512) { _, _ -> }
            }
            val expected = update.checksum(checksum.toString("US-ASCII"))
            progress(0, -1)
            reader.read(update.url) { stream, length ->
                val digest = partial.outputStream().use { copyChecked(stream, it, length, MAX_APK, progress) }
                require(digest == expected)
            }
            verifying()
            require(verify(update, partial))
            if (!directory.isDirectory && !directory.mkdirs()) throw IOException()
            val ready = File(directory, "$expected-" + update.name)
            if (!partial.renameTo(ready)) throw IOException()
            return ready
        } finally { partial.delete() }
    }
}
