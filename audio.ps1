# Listens to what one of the computer's sound outputs is playing and prints its spectrum.
#   -List            prints the name of every active output, one per line, and exits
#   -Device "Aux"    listens to the first output whose name contains that text (empty = the default output)
#   -Seconds 3       stops after that many seconds (0 = run until closed)
#   -Lease, -LeaseId, -ParentPid: the script stops by itself when the lease file no longer holds its id (a newer one has
#                    taken over) or when the program that started it is no longer running
# Each output line is 74 numbers (0..255), about 80 times a second:
#   64 loudness values, one per frequency band from 40 Hz to 12 kHz (left and right together),
#   8 balance values, one per group of eight bands (0 = all left, 128 = centre, 255 = all right),
#   the overall loudness of the left and of the right channel,
#   and 61 values, one per piano key from C2 to C7: how strongly that note sounds (from a longer, finer analysis).
# The sound itself is never saved or sent anywhere; only these loudness numbers leave the script.
param([switch]$List, [string]$Device = '', [int]$Seconds = 0, [string]$Lease = '', [string]$LeaseId = '', [int]$ParentPid = 0)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;

namespace AbyssAudio {
	[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }

	[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
	interface IMMDeviceEnumerator {
		[PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
		[PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
	}
	[Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
	interface IMMDeviceCollection {
		[PreserveSig] int GetCount(out int count);
		[PreserveSig] int Item(int index, out IMMDevice device);
	}
	[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
	interface IMMDevice {
		[PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
		[PreserveSig] int OpenPropertyStore(int access, out IPropertyStore store);
		[PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
		[PreserveSig] int GetState(out int state);
	}
	[Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
	interface IPropertyStore {
		[PreserveSig] int GetCount(out int count);
		[PreserveSig] int GetAt(int index, out PropertyKey key);
		[PreserveSig] int GetValue(ref PropertyKey key, out PropVariant value);
	}
	[StructLayout(LayoutKind.Sequential)] struct PropertyKey { public Guid fmtid; public int pid; }
	[StructLayout(LayoutKind.Sequential)] struct PropVariant { public short vt; public short r1; public short r2; public short r3; public IntPtr p; public IntPtr p2; }

	[Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
	interface IAudioClient {
		[PreserveSig] int Initialize(int shareMode, int streamFlags, long bufferDuration, long periodicity, IntPtr format, IntPtr sessionGuid);
		[PreserveSig] int GetBufferSize(out uint frames);
		[PreserveSig] int GetStreamLatency(out long latency);
		[PreserveSig] int GetCurrentPadding(out uint padding);
		[PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
		[PreserveSig] int GetMixFormat(out IntPtr format);
		[PreserveSig] int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
		[PreserveSig] int Start();
		[PreserveSig] int Stop();
		[PreserveSig] int Reset();
		[PreserveSig] int SetEventHandle(IntPtr handle);
		[PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
	}
	[Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
	interface IAudioCaptureClient {
		[PreserveSig] int GetBuffer(out IntPtr data, out int frames, out int flags, out long devicePosition, out long qpcPosition);
		[PreserveSig] int ReleaseBuffer(int frames);
		[PreserveSig] int GetNextPacketSize(out int frames);
	}

	public static class Listener {
		static string NameOf(IMMDevice d) {
			IPropertyStore ps; if (d.OpenPropertyStore(0, out ps) != 0) return "";
			PropertyKey k = new PropertyKey(); k.fmtid = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"); k.pid = 14;
			PropVariant v; if (ps.GetValue(ref k, out v) != 0 || v.vt != 31) return "";
			return Marshal.PtrToStringUni(v.p) ?? "";
		}
		static List<IMMDevice> Outputs(IMMDeviceEnumerator en) {
			List<IMMDevice> list = new List<IMMDevice>(); IMMDeviceCollection col;
			if (en.EnumAudioEndpoints(0, 1, out col) != 0) return list;
			int n; col.GetCount(out n);
			for (int i = 0; i < n; i++) { IMMDevice d; if (col.Item(i, out d) == 0) list.Add(d); }
			return list;
		}
		public static string[] List() {
			IMMDeviceEnumerator en = (IMMDeviceEnumerator)new MMDeviceEnumerator();
			List<string> names = new List<string>();
			foreach (IMMDevice d in Outputs(en)) { string s = NameOf(d); if (s.Length > 0) names.Add(s); }
			return names.ToArray();
		}
		public static void Run(string want, int seconds, string leaseFile, string leaseId, int parentPid) {
			IMMDeviceEnumerator en = (IMMDeviceEnumerator)new MMDeviceEnumerator();
			IMMDevice dev = null; string name = "";
			if (!string.IsNullOrEmpty(want)) foreach (IMMDevice d in Outputs(en)) { string s = NameOf(d); if (s.IndexOf(want, StringComparison.OrdinalIgnoreCase) >= 0) { dev = d; name = s; break; } }
			if (dev == null) { if (en.GetDefaultAudioEndpoint(0, 1, out dev) != 0 || dev == null) throw new Exception("no sound output found"); name = NameOf(dev); }
			Guid iidClient = new Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"); object o;
			int hr = dev.Activate(ref iidClient, 23, IntPtr.Zero, out o); if (hr != 0) throw new Exception("Activate failed 0x" + hr.ToString("X"));
			IAudioClient client = (IAudioClient)o; IntPtr fmt; client.GetMixFormat(out fmt);
			int channels = Marshal.ReadInt16(fmt, 2), rate = Marshal.ReadInt32(fmt, 4), bits = Marshal.ReadInt16(fmt, 14);
			hr = client.Initialize(0, 0x00020000, 2000000, 0, fmt, IntPtr.Zero); if (hr != 0) throw new Exception("Initialize failed 0x" + hr.ToString("X"));
			Guid iidCapture = new Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317");
			hr = client.GetService(ref iidCapture, out o); if (hr != 0) throw new Exception("GetService failed 0x" + hr.ToString("X"));
			IAudioCaptureClient cap = (IAudioCaptureClient)o; client.Start();
			Console.Out.WriteLine("ready " + name); Console.Out.Flush();

			const int N = 2048, NL = 8192; float[] ringL = new float[N], ringR = new float[N], ringM = new float[NL]; int pos = 0, posM = 0, tick = 0; int[] notes = new int[61];
			double[] reL = new double[NL], imL = new double[NL], winL = new double[NL]; for (int i = 0; i < NL; i++) winL[i] = 0.5 - 0.5 * Math.Cos(2 * Math.PI * i / (NL - 1)); float[] tmp = new float[4096 * 8];
			double[] re = new double[N], im = new double[N], re2 = new double[N], im2 = new double[N], win = new double[N], mL = new double[N / 2 + 2], mR = new double[N / 2 + 2];
			for (int i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.Cos(2 * Math.PI * i / (N - 1));
			DateTime end = DateTime.UtcNow.AddSeconds(seconds), next = DateTime.UtcNow; bool silent = true;
			System.Text.StringBuilder sb = new System.Text.StringBuilder();
			DateTime nextCheck = DateTime.UtcNow.AddSeconds(2);
			while (seconds == 0 || DateTime.UtcNow < end) {
				if (DateTime.UtcNow >= nextCheck) {
					nextCheck = DateTime.UtcNow.AddSeconds(2);
					if (!string.IsNullOrEmpty(leaseFile)) { try { if (System.IO.File.ReadAllText(leaseFile).Trim() != leaseId) break; } catch { } }
					if (parentPid > 0) { try { System.Diagnostics.Process.GetProcessById(parentPid); } catch { break; } }
				}
				int frames; cap.GetNextPacketSize(out frames);
				while (frames > 0) {
					IntPtr data; int got, flags; long p1, p2;
					if (cap.GetBuffer(out data, out got, out flags, out p1, out p2) != 0) break;
					int count = got * channels;
					if ((flags & 2) == 0 && bits == 32 && count > 0) {
						if (count > tmp.Length) tmp = new float[count];
						Marshal.Copy(data, tmp, 0, count);
						for (int f = 0; f < got; f++) { float a1 = tmp[f * channels], b1 = channels > 1 ? tmp[f * channels + 1] : a1; ringL[pos] = a1; ringR[pos] = b1; pos = (pos + 1) % N; ringM[posM] = (a1 + b1) * 0.5f; posM = (posM + 1) % NL; }
						silent = false;
					} else { for (int f = 0; f < got; f++) { ringL[pos] = 0; ringR[pos] = 0; pos = (pos + 1) % N; ringM[posM] = 0; posM = (posM + 1) % NL; } }
					cap.ReleaseBuffer(got); cap.GetNextPacketSize(out frames);
				}
				if (DateTime.UtcNow >= next) {
					next = DateTime.UtcNow.AddMilliseconds(12);
					double sumL = 0, sumR = 0;
					for (int i = 0; i < N; i++) { double a0 = ringL[(pos + i) % N], b0 = ringR[(pos + i) % N]; re[i] = a0 * win[i]; im[i] = 0; re2[i] = b0 * win[i]; im2[i] = 0; if (i >= N - 512) { sumL += a0 * a0; sumR += b0 * b0; } }
					Fft(re, im); Fft(re2, im2);
					for (int j = 0; j <= N / 2; j++) { mL[j] = Math.Sqrt(re[j] * re[j] + im[j] * im[j]) / (N / 4.0); mR[j] = Math.Sqrt(re2[j] * re2[j] + im2[j] * im2[j]) / (N / 4.0); }
					double hz = (double)rate / N; sb.Length = 0;
					double[] gl = new double[8], gr = new double[8];
					for (int k = 0; k < 64; k++) {
						double flo = 40 * Math.Pow(300, k / 64.0) / hz, fhi = 40 * Math.Pow(300, (k + 1) / 64.0) / hz, aL, aR;
						int lo = (int)flo, hi = (int)fhi;
						if (hi - lo < 2) {            // a band narrower than the analysis can resolve: read between two points instead
							double c = (flo + fhi) / 2; int i0 = (int)c; double fr = c - i0;
							aL = mL[i0] * (1 - fr) + mL[i0 + 1] * fr; aR = mR[i0] * (1 - fr) + mR[i0 + 1] * fr;
						} else { aL = 0; aR = 0; for (int j = lo; j < hi && j < N / 2; j++) { aL += mL[j]; aR += mR[j]; } aL /= (hi - lo); aR /= (hi - lo); }
						gl[k >> 3] += aL; gr[k >> 3] += aR;
						double db = 20 * Math.Log10((aL + aR) / 2 + 1e-9), v = (db + 85) / 65;       // -85 dB .. -20 dB -> 0 .. 1
						if (k > 0) sb.Append(' '); sb.Append((int)(Math.Max(0, Math.Min(1, v)) * 255));
					}
					for (int g = 0; g < 8; g++) { double tot = gl[g] + gr[g], bal = tot < 1e-7 ? 0 : (gr[g] - gl[g]) / tot; sb.Append(' '); sb.Append((int)Math.Round(128 + 127 * Math.Max(-1, Math.Min(1, bal)))); }
					double dL = 10 * Math.Log10(sumL / 512 + 1e-12), dR = 10 * Math.Log10(sumR / 512 + 1e-12);       // -60 dB .. 0 dB -> 0 .. 1
					sb.Append(' '); sb.Append((int)(Math.Max(0, Math.Min(1, (dL + 60) / 60)) * 255)); sb.Append(' '); sb.Append((int)(Math.Max(0, Math.Min(1, (dR + 60) / 60)) * 255));
					// Notes: a four times longer stretch of sound separates neighbouring piano keys. It is slower, so it runs on every fourth reading.
					if ((tick++ & 3) == 0) {
						for (int i = 0; i < NL; i++) { reL[i] = ringM[(posM + i) % NL] * winL[i]; imL[i] = 0; }
						Fft(reL, imL); double hzL = (double)rate / NL;
						for (int m = 0; m < 61; m++) {
							double fq = 440.0 * Math.Pow(2, (m + 36 - 69) / 12.0), lo2 = fq * Math.Pow(2, -0.4 / 12) / hzL, hi2 = fq * Math.Pow(2, 0.4 / 12) / hzL, best = 0;
							int i0 = (int)lo2, i1 = (int)hi2 + 1;
							if (i1 - i0 < 3) { double c = fq / hzL; int j = (int)c; double fr = c - j; best = (Math.Sqrt(reL[j] * reL[j] + imL[j] * imL[j]) * (1 - fr) + Math.Sqrt(reL[j + 1] * reL[j + 1] + imL[j + 1] * imL[j + 1]) * fr) / (NL / 4.0); }
							else for (int j = i0; j <= i1 && j < NL / 2; j++) { double mg = Math.Sqrt(reL[j] * reL[j] + imL[j] * imL[j]) / (NL / 4.0); if (mg > best) best = mg; }
							double dbn = 20 * Math.Log10(best + 1e-9); notes[m] = (int)(Math.Max(0, Math.Min(1, (dbn + 85) / 65)) * 255);
						}
					}
					for (int m = 0; m < 61; m++) { sb.Append(' '); sb.Append(notes[m]); }
					if (silent) { sb.Length = 0; for (int k = 0; k < 135; k++) { if (k > 0) sb.Append(' '); sb.Append(k >= 64 && k < 72 ? "128" : "0"); } }
					Console.Out.WriteLine(sb.ToString()); Console.Out.Flush(); silent = true;
				}
				Thread.Sleep(3);
			}
			client.Stop();
		}
		static void Fft(double[] re, double[] im) {
			int n = re.Length;
			for (int i = 1, j = 0; i < n; i++) { int bit = n >> 1; for (; (j & bit) != 0; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { double t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
			for (int len = 2; len <= n; len <<= 1) {
				double ang = -2 * Math.PI / len, wr = Math.Cos(ang), wi = Math.Sin(ang);
				for (int i = 0; i < n; i += len) {
					double cr = 1, ci = 0;
					for (int j = 0; j < len / 2; j++) {
						int a = i + j, b = i + j + len / 2;
						double xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
						re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
						double nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
					}
				}
			}
		}
	}
}
'@
if ($List) { [AbyssAudio.Listener]::List() | ForEach-Object { [Console]::Out.WriteLine($_) }; exit 0 }
[AbyssAudio.Listener]::Run($Device, $Seconds, $Lease, $LeaseId, $ParentPid)
