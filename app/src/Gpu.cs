using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace ProcessPond
{
    /// <summary>Load of the graphics card: the 3D figure from Task Manager, through the Windows performance counters.</summary>
    class Gpu
    {
        [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern int PdhOpenQuery(string source, IntPtr user, out IntPtr query);
        [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern int PdhAddEnglishCounter(IntPtr query, string path, IntPtr user, out IntPtr counter);
        [DllImport("pdh.dll")] static extern int PdhCollectQueryData(IntPtr query);
        [DllImport("pdh.dll", CharSet = CharSet.Unicode)] static extern int PdhGetFormattedCounterArray(IntPtr counter, int format, ref int size, out int count, IntPtr items);

        const int FormatDouble = 0x200, MoreData = unchecked((int)0x800007D2);
        IntPtr query, counter;
        bool missing;

        /// <summary>0..1, or -1 when not known (the first call, or a card without counters).</summary>
        public double Load()
        {
            if (missing) return -1;
            if (query == IntPtr.Zero)
            {
                missing = PdhOpenQuery(null, IntPtr.Zero, out query) != 0
                    || PdhAddEnglishCounter(query, @"\GPU Engine(*engtype_3D)\Utilization Percentage", IntPtr.Zero, out counter) != 0;
                if (!missing) PdhCollectQueryData(query);
                return -1; // a load is the difference between two readings
            }
            if (PdhCollectQueryData(query) != 0) return -1;
            int size = 0, count;
            if (PdhGetFormattedCounterArray(counter, FormatDouble, ref size, out count, IntPtr.Zero) != MoreData) return -1;
            IntPtr items = Marshal.AllocHGlobal(size);
            try
            {
                if (PdhGetFormattedCounterArray(counter, FormatDouble, ref size, out count, items) != 0) return -1;
                // One item per process and engine, named "pid_1234_luid_0x0_0xB2F4_phys_0_eng_0_engtype_3D".
                // Processes are added up; of several engines or cards the busiest one counts.
                var engines = new Dictionary<string, double>();
                double most = 0;
                for (int i = 0; i < count; i++)
                {
                    IntPtr item = IntPtr.Add(items, i * 24); // name, status, value
                    if (Marshal.ReadInt32(item, 8) > 1) continue; // no valid value
                    string name = Marshal.PtrToStringUni(Marshal.ReadIntPtr(item));
                    int cut = name.IndexOf("_luid", StringComparison.Ordinal);
                    string engine = cut < 0 ? name : name.Substring(cut);
                    double sum;
                    engines.TryGetValue(engine, out sum);
                    engines[engine] = sum += BitConverter.Int64BitsToDouble(Marshal.ReadInt64(item, 16));
                    most = Math.Max(most, sum);
                }
                return Math.Min(1, most / 100);
            }
            finally { Marshal.FreeHGlobal(items); }
        }
    }
}
