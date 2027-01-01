package ir.scrub.study;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.zip.GZIPInputStream;

/**
 * Pure-Java binary delta patch applier (SPATCH01 format, zero native .so libraries).
 * Reconstructs the exact signed target APK byte-for-byte from the currently installed base APK
 * plus a compact gzipped COPY/ADD patch, verifying both source and target SHA-256 checksums.
 */
final class ScrubApkPatcher {

    private static final byte[] MAGIC = "SPATCH01".getBytes(StandardCharsets.US_ASCII);
    private static final int OP_END = 0x00;
    private static final int OP_COPY = 0x01;
    private static final int OP_ADD = 0x02;
    private static final int BUF_SIZE = 65536;
    private static final long MAX_NEW_APK_BYTES = 200L * 1024L * 1024L;

    interface ProgressListener {
        void onProgress(long bytesDone, long totalBytes);
    }

    private ScrubApkPatcher() {}

    static void applyPatch(
        File oldApk,
        File patchFile,
        File outApk,
        String expectedNewShaHex,
        ProgressListener listener
    ) throws Exception {
        if (oldApk == null || !oldApk.isFile()) {
            throw new IOException("Base APK unavailable");
        }
        long actualOldSize = oldApk.length();

        File parent = outApk.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        File tmpOut = new File(parent, outApk.getName() + ".part");
        if (tmpOut.exists()) tmpOut.delete();

        MessageDigest outDigest = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[BUF_SIZE];

        try (
            DataInputStream in = new DataInputStream(
                new BufferedInputStream(new GZIPInputStream(new FileInputStream(patchFile), BUF_SIZE), BUF_SIZE)
            );
            RandomAccessFile raf = new RandomAccessFile(oldApk, "r");
            BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(tmpOut), BUF_SIZE)
        ) {
            byte[] magic = new byte[8];
            in.readFully(magic);
            if (!Arrays.equals(magic, MAGIC)) {
                throw new IOException("Invalid patch header");
            }

            long expectedOldSize = in.readLong();
            long expectedNewSize = in.readLong();
            byte[] expectedOldSha = new byte[32];
            byte[] expectedNewSha = new byte[32];
            in.readFully(expectedOldSha);
            in.readFully(expectedNewSha);

            if (expectedOldSize != actualOldSize) {
                throw new IOException("Base APK size mismatch");
            }
            if (expectedNewSize <= 0L || expectedNewSize > MAX_NEW_APK_BYTES) {
                throw new IOException("Invalid target APK size");
            }

            // Verify source APK SHA-256 before copying slices
            byte[] actualOldSha = sha256Bytes(oldApk);
            if (!Arrays.equals(expectedOldSha, actualOldSha)) {
                throw new IOException("Base APK SHA-256 mismatch");
            }

            long written = 0L;
            long lastEmit = 0L;
            while (true) {
                int op;
                try {
                    op = in.readUnsignedByte();
                } catch (EOFException eof) {
                    throw new IOException("Truncated patch stream", eof);
                }
                if (op == OP_END) break;

                if (op == OP_COPY) {
                    long offset = in.readLong();
                    long len = in.readInt() & 0xFFFFFFFFL;
                    if (offset < 0L || len < 0L || offset + len > actualOldSize) {
                        throw new IOException("Invalid COPY bounds");
                    }
                    if (written + len > expectedNewSize) {
                        throw new IOException("Output exceeds expected size");
                    }
                    raf.seek(offset);
                    long rem = len;
                    while (rem > 0L) {
                        int ask = (int) Math.min(buf.length, rem);
                        int got = raf.read(buf, 0, ask);
                        if (got < 0) throw new IOException("Unexpected EOF reading base APK");
                        out.write(buf, 0, got);
                        outDigest.update(buf, 0, got);
                        rem -= got;
                        written += got;
                    }
                } else if (op == OP_ADD) {
                    long len = in.readInt() & 0xFFFFFFFFL;
                    if (len < 0L || written + len > expectedNewSize) {
                        throw new IOException("Invalid ADD bounds");
                    }
                    long rem = len;
                    while (rem > 0L) {
                        int ask = (int) Math.min(buf.length, rem);
                        in.readFully(buf, 0, ask);
                        out.write(buf, 0, ask);
                        outDigest.update(buf, 0, ask);
                        rem -= ask;
                        written += ask;
                    }
                } else {
                    throw new IOException("Unknown patch opcode: " + op);
                }

                if (listener != null && (written - lastEmit >= 262144L || written == expectedNewSize)) {
                    lastEmit = written;
                    listener.onProgress(written, expectedNewSize);
                }
            }

            out.flush();
            if (written != expectedNewSize) {
                throw new IOException("Reconstructed APK size mismatch");
            }
            byte[] actualNewSha = outDigest.digest();
            if (!Arrays.equals(expectedNewSha, actualNewSha)) {
                throw new IOException("Reconstructed APK SHA-256 mismatch (patch)");
            }
            String actualHex = ScrubOtaStore.toHex(actualNewSha);
            if (expectedNewShaHex != null && !expectedNewShaHex.isEmpty() && !actualHex.equalsIgnoreCase(expectedNewShaHex)) {
                throw new IOException("Reconstructed APK SHA-256 mismatch (manifest)");
            }
        } catch (Exception e) {
            tmpOut.delete();
            throw e;
        }

        if (outApk.exists()) outApk.delete();
        if (!tmpOut.renameTo(outApk)) {
            tmpOut.delete();
            throw new IOException("Failed to finalize reconstructed APK");
        }
    }

    private static byte[] sha256Bytes(File file) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (BufferedInputStream in = new BufferedInputStream(new FileInputStream(file), BUF_SIZE)) {
            byte[] buf = new byte[BUF_SIZE];
            int n;
            while ((n = in.read(buf)) != -1) {
                md.update(buf, 0, n);
            }
        }
        return md.digest();
    }
}
