// CloudLab-KubeOVN native helpers, compiled at runtime with Add-Type (C# 5, .NET Framework).
//  - Qcow2ToVhd: converts the official Ubuntu qcow2 cloud image to a fixed VHD
//    (raw disk + 512-byte VHD footer), which Hyper-V's Convert-VHD turns into VHDX.
//    Supports qcow2 v2/v3, zlib-compressed clusters, no backing files, no encryption.
//  - IsoWriter: writes an IMAPI2 result stream (cloud-init NoCloud seed ISO) to disk.
using System;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices.ComTypes;

namespace CloudLab
{
    public static class Qcow2ToVhd
    {
        static ulong BE64(byte[] b, int o) { ulong v = 0; for (int i = 0; i < 8; i++) v = (v << 8) | b[o + i]; return v; }
        static uint BE32(byte[] b, int o) { return (uint)((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]); }
        static void PutBE64(byte[] b, int o, ulong v) { for (int i = 7; i >= 0; i--) { b[o + i] = (byte)(v & 0xff); v >>= 8; } }
        static void PutBE32(byte[] b, int o, uint v) { for (int i = 3; i >= 0; i--) { b[o + i] = (byte)(v & 0xff); v >>= 8; } }

        static byte[] ReadAt(FileStream f, long offset, int count)
        {
            byte[] buf = new byte[count];
            f.Seek(offset, SeekOrigin.Begin);
            int read = 0;
            while (read < count)
            {
                int n = f.Read(buf, read, count - read);
                if (n <= 0) break;
                read += n;
            }
            return buf;
        }

        /// <summary>Returns the virtual disk size in bytes.</summary>
        public static long Convert(string qcow2Path, string vhdPath, Action<int> progress)
        {
            using (FileStream src = new FileStream(qcow2Path, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                byte[] h = ReadAt(src, 0, 112);
                if (BE32(h, 0) != 0x514649FB) throw new InvalidDataException("Not a qcow2 image");
                uint version = BE32(h, 4);
                if (version != 2 && version != 3) throw new InvalidDataException("Unsupported qcow2 version " + version);
                if (BE64(h, 8) != 0) throw new InvalidDataException("Backing files are not supported");
                int clusterBits = (int)BE32(h, 20);
                long size = (long)BE64(h, 24);
                if (BE32(h, 32) != 0) throw new InvalidDataException("Encrypted images are not supported");
                uint l1Size = BE32(h, 36);
                long l1Offset = (long)BE64(h, 40);
                if (version == 3)
                {
                    ulong incompatible = BE64(h, 72);
                    uint headerLength = BE32(h, 100);
                    if ((incompatible & 0x8UL) != 0 && headerLength > 104 && h[104] != 0)
                        throw new InvalidDataException("Only zlib compression is supported");
                    if ((incompatible & ~0x8UL) != 0) throw new InvalidDataException("Unsupported qcow2 incompatible features: " + incompatible);
                }
                if (size % 512 != 0) throw new InvalidDataException("Virtual size is not sector aligned");

                int clusterSize = 1 << clusterBits;
                int l2Entries = clusterSize / 8;
                int csizeShift = 62 - (clusterBits - 8);
                ulong csizeMask = (1UL << (clusterBits - 8)) - 1;
                ulong coffsetMask = (1UL << csizeShift) - 1;
                const ulong OffsetMask = 0x00FFFFFFFFFFFE00UL;
                const ulong CompressedFlag = 1UL << 62;

                byte[] l1 = ReadAt(src, l1Offset, (int)(l1Size * 8));
                using (FileStream dst = new FileStream(vhdPath, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    dst.SetLength(size);
                    long totalClusters = (size + clusterSize - 1) / clusterSize;
                    int lastPct = -1;
                    for (long i1 = 0; i1 < l1Size; i1++)
                    {
                        ulong l1e = BE64(l1, (int)(i1 * 8)) & OffsetMask;
                        if (l1e == 0) continue;
                        byte[] l2 = ReadAt(src, (long)l1e, clusterSize);
                        for (int i2 = 0; i2 < l2Entries; i2++)
                        {
                            long guestCluster = i1 * l2Entries + i2;
                            if (guestCluster >= totalClusters) break;
                            ulong e = BE64(l2, i2 * 8);
                            long guestOffset = guestCluster * clusterSize;
                            int len = (int)Math.Min(clusterSize, size - guestOffset);
                            byte[] data = null;
                            if ((e & CompressedFlag) != 0)
                            {
                                ulong desc = e & ((1UL << 62) - 1);
                                long hostOffset = (long)(desc & coffsetMask);
                                long sectors = (long)((desc >> csizeShift) & csizeMask) + 1;
                                int csize = (int)(sectors * 512 - (hostOffset & 511));
                                byte[] comp = ReadAt(src, hostOffset, csize);
                                data = new byte[clusterSize];
                                using (DeflateStream z = new DeflateStream(new MemoryStream(comp), CompressionMode.Decompress))
                                {
                                    int got = 0;
                                    while (got < clusterSize)
                                    {
                                        int n = z.Read(data, got, clusterSize - got);
                                        if (n <= 0) break;
                                        got += n;
                                    }
                                }
                            }
                            else
                            {
                                ulong hostOffset = e & OffsetMask;
                                bool zeroFlag = (e & 1UL) != 0;
                                if (hostOffset == 0 || zeroFlag) continue; // unallocated or zero cluster
                                data = ReadAt(src, (long)hostOffset, clusterSize);
                            }
                            dst.Seek(guestOffset, SeekOrigin.Begin);
                            dst.Write(data, 0, len);
                        }
                        int pct = (int)(100L * (i1 + 1) * l2Entries / Math.Max(1, Math.Max(totalClusters, l1Size * (long)l2Entries)));
                        if (progress != null && pct != lastPct) { lastPct = pct; progress(Math.Min(100, pct)); }
                    }
                    dst.Seek(size, SeekOrigin.Begin);
                    byte[] footer = VhdFooter(size);
                    dst.Write(footer, 0, footer.Length);
                }
                if (progress != null) progress(100);
                return size;
            }
        }

        /// <summary>Fixed-disk VHD footer (Microsoft VHD specification 1.0).</summary>
        public static byte[] VhdFooter(long size)
        {
            byte[] f = new byte[512];
            byte[] cookie = System.Text.Encoding.ASCII.GetBytes("conectix");
            Array.Copy(cookie, 0, f, 0, 8);
            PutBE32(f, 8, 2);                 // features
            PutBE32(f, 12, 0x00010000);       // file format version
            PutBE64(f, 16, ulong.MaxValue);   // data offset: none for fixed disks
            PutBE32(f, 24, (uint)(DateTime.UtcNow - new DateTime(2000, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalSeconds);
            Array.Copy(System.Text.Encoding.ASCII.GetBytes("clab"), 0, f, 28, 4);
            PutBE32(f, 32, 0x00010000);       // creator version
            PutBE32(f, 36, 0x5769326B);       // creator host OS "Wi2k"
            PutBE64(f, 40, (ulong)size);      // original size
            PutBE64(f, 48, (ulong)size);      // current size
            long total = size / 512;
            if (total > 65535L * 16 * 255) total = 65535L * 16 * 255;
            long spt, heads, cth;
            if (total >= 65535L * 16 * 63) { spt = 255; heads = 16; cth = total / spt; }
            else
            {
                spt = 17; cth = total / spt;
                heads = (cth + 1023) / 1024;
                if (heads < 4) heads = 4;
                if (cth >= heads * 1024 || heads > 16) { spt = 31; heads = 16; cth = total / spt; }
                if (cth >= heads * 1024) { spt = 63; heads = 16; cth = total / spt; }
            }
            long cyl = cth / heads;
            f[56] = (byte)((cyl >> 8) & 0xff); f[57] = (byte)(cyl & 0xff);
            f[58] = (byte)heads; f[59] = (byte)spt;
            PutBE32(f, 60, 2);                // disk type: fixed
            Array.Copy(Guid.NewGuid().ToByteArray(), 0, f, 68, 16);
            uint sum = 0;
            for (int i = 0; i < 512; i++) sum += f[i];
            PutBE32(f, 64, ~sum);
            return f;
        }
    }

    public static class IsoWriter
    {
        public static void Write(string path, object comStream, int blockSize, int totalBlocks)
        {
            IStream stream = (IStream)comStream;
            byte[] buf = new byte[blockSize];
            using (FileStream fs = File.Open(path, FileMode.Create, FileAccess.Write))
            {
                for (int i = 0; i < totalBlocks; i++)
                {
                    stream.Read(buf, blockSize, IntPtr.Zero);
                    fs.Write(buf, 0, blockSize);
                }
            }
        }
    }
}
