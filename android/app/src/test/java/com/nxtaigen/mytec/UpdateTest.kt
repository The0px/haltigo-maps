package com.nxtaigen.mytec

import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.CancellationException
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class UpdateTest {
    @get:Rule val folder = TemporaryFolder()
    private val cache get() = folder.root
    private val update = Update(1007, "0.1.7")
    private val bytes = ByteArray(150_000) { (it % 219).toByte() }
    private val hash = MessageDigest.getInstance("SHA-256").digest(bytes).hexDigest()
    private val checksum = "$hash  Haltigo-Maps-0.1.7.apk\n"

    private fun store(
        metadata: String = checksum,
        data: ByteArray = bytes,
        size: Long = data.size.toLong(),
        trusted: Boolean = true,
    ) = ApkStore(cache, AssetReader { url, consume ->
        when (url) {
            update.url + ".sha256" -> consume(metadata.byteInputStream(), metadata.length.toLong())
            update.url -> consume(data.inputStream(), size)
            else -> fail("Unexpected request")
        }
    }) { release, file -> trusted && release == update && file.readBytes().contentEquals(bytes) }

    private fun ApkStore.fetch() = download(update, { _, _ -> }, {})

    @Test fun onlyCanonicalIncreasingReleaseNumbersBuildAssetPaths() {
        assertEquals("https://github.com/The0px/haltigo-maps/releases/download/android-v0.1.7/Haltigo-Maps-0.1.7.apk", update.url)
        assertEquals("Haltigo-Maps-1.4.10.apk", Update(1004010, "1.4.10").name)
        assertEquals(2100000000, Update(2100000000, "2100.0.0").code)
        for (invalid in listOf("0.1.7/../../other", "0.1.7#extra", "0.01.7", "0.1.07", "0.1.7\n", "0.1.8", "0.0.1007", "9999.1.0"))
            assertThrows(IllegalArgumentException::class.java) { Update(1007, invalid) }
        assertThrows(IllegalArgumentException::class.java) { Update(0, "0.0.0") }
        assertThrows(IllegalArgumentException::class.java) { Update(2100000001, "2100.0.1") }
    }

    @Test fun redirectsAreRestrictedToGithubAssetsOfTheOfficialRepository() {
        val link = "https://release-assets.githubusercontent.com/github-production-release-asset/1494289446/abc-012?sig=ok"
        assertEquals(link, githubAsset(link).toString())
        for (bad in listOf(
            link.replace("https:", "http:"), link.replace(".com/", ".com.example.org/"),
            link.replace(".com/", ".com:8080/"), link.replace("https://", "https://user@"),
            link.replace("1494289446", "0"), link.replace("abc-012", "../abc"), link + "#fragment",
            "file:///cache/other.apk", "https://github.com/The0px/other/releases/"
        )) assertTrue(runCatching { githubAsset(bad) }.isFailure)
    }

    @Test fun wrongApplicationSignerVersionAndDowngradeAreRejected() {
        val installed = ApkIdentity("com.nxtaigen.mytec", 1006, "0.1.6", "official")
        val candidate = installed.copy(code = 1007, version = update.version)
        assertTrue(update.matches(installed, candidate))
        for (wrong in listOf(
            candidate.copy(id = "other"), candidate.copy(code = 1006), candidate.copy(version = "0.1.8"),
            candidate.copy(signer = "other"), candidate.copy(signer = "")
        )) assertFalse(update.matches(installed, wrong))
        assertFalse(update.matches(candidate, candidate))
        assertFalse(update.matches(installed.copy(code = 1008), candidate))
        assertFalse(update.matches(installed.copy(id = "com.nxtaigen.mytec.dev"), candidate))
    }

    @Test fun streamsChecksThenRestoresVerifiedFilesWithoutNetwork() {
        val reports = mutableListOf<Long>()
        var verified = false
        val file = store().download(update, { read, total ->
            if (read > 0) {
                assertEquals(bytes.size.toLong(), total)
                assertFalse(verified)
                reports.add(read)
            }
        }, { verified = true })
        assertTrue(verified)
        assertTrue(reports.size > 1)
        assertEquals(reports.sorted(), reports)
        assertEquals(bytes.size.toLong(), reports.last())
        assertArrayEquals(bytes, file.readBytes())
        assertEquals(File(cache, "updates"), file.parentFile)
        val offline = ApkStore(cache, AssetReader { _, _ -> fail("Unexpected network access") }) { _, _ -> true }
        assertEquals(file, offline.restore(update))
        assertTrue(offline.valid(update, file))
        file.writeText("modified")
        assertFalse(offline.valid(update, file))
        assertNull(offline.restore(update))
        assertFalse(file.exists())
    }

    @Test fun aCacheEvictionDuringThePermissionPromptAllowsASecondDownload() {
        val store = store()
        val file = store.fetch()
        assertTrue(file.delete())
        assertNull(store.restore(update))
        assertFalse(store.valid(update, file))
        val retry = store.fetch()
        assertTrue(store.valid(update, retry))
    }

    @Test fun checksumBindsExactlyOneAssetAndRejectsOversizedResponses() {
        assertEquals(hash, update.checksum(checksum))
        for (bad in listOf(
            "", checksum.replace("0.1.7", "0.1.8"), checksum + checksum, checksum.drop(1), "x".repeat(513),
            checksum.replace(hash, "0".repeat(64)), checksum.replace(hash, "z".repeat(64))
        )) {
            assertThrows(IllegalArgumentException::class.java) { store(metadata = bad).fetch() }
            assertTrue(cache.listFiles()!!.isEmpty())
        }
    }

    @Test fun invalidTruncatedAndUntrustedFilesAreNeverOffered() {
        for (invalid in listOf(
            store(data = byteArrayOf()), store(size = 64L * 1024 * 1024 + 1), store(size = bytes.size + 1L),
            store(size = bytes.size - 1L), store(data = bytes.copyOf(200)), store(trusted = false)
        )) {
            assertThrows(IllegalArgumentException::class.java) { invalid.fetch() }
            assertTrue(cache.listFiles()!!.isEmpty())
        }
    }

    @Test fun interruptedDownloadsCanRetryWithoutLeakingThePartialFile() {
        for (fault in listOf(CancellationException(), IOException())) {
            assertThrows(fault.javaClass) {
                store().download(update, { read, _ -> if (read > 65_536) throw fault }, {})
            }
            assertTrue(cache.listFiles()!!.isEmpty())
        }
        val file = store(size = -1).fetch()
        assertTrue(file.exists())
        assertNull(store().restore(Update(1008, "0.1.8")))
        assertFalse(file.exists())
        val old = store().fetch()
        assertNull(store().restore(null))
        assertFalse(old.exists())
    }
}
