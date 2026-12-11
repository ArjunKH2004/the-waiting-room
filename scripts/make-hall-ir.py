# Used by scripts/process-music.sh.
# A large, empty hall: 60 ms pre-delay, a few early reflections, then a dense tail that
# decays over ~5 s (RT60), losing its highs faster than its lows (damping ~60%, tone-high ~40%).
# Left and right are independent (full stereo width). Writes a 44.1 kHz stereo 16-bit WAV.
import numpy as np, wave, sys
sr = 44100; length = 6.5; rt60 = 5.0; pre = 0.060
n = int(sr * length); rng = np.random.default_rng(7)
t = np.arange(n) / sr
def lowpass(x, fc):
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / sr)
    return np.fft.irfft(X / np.sqrt(1 + (f / fc) ** 4), len(x))  # 2nd-order-like magnitude
chans = []
for ch in range(2):
    noise = rng.standard_normal(n)
    low = lowpass(noise, 2200.0) * np.exp(-6.91 * t / rt60)            # the warm body of the tail
    high = (noise - lowpass(noise, 2200.0)) * np.exp(-6.91 * t / 1.6) * 0.4  # highs die away sooner
    tail = (low + high) * np.clip(t / 0.08, 0, 1) ** 1.5                 # builds up over the first 80 ms
    ir = np.zeros(n)
    for d, g in [(0.011, 0.5), (0.019, 0.38), (0.027, 0.3), (0.041, 0.24), (0.058, 0.18)]:  # early reflections
        ir[int((d + (0.003 if ch else 0)) * sr)] += g * (1 if rng.random() > 0.5 else -1)
    ir = ir * 0.12 + tail / np.sqrt(np.sum(tail ** 2))
    ir = np.concatenate([np.zeros(int(pre * sr)), ir])[:n]
    chans.append(ir)
ir = np.stack(chans, 1)
ir /= np.sqrt(np.sum(ir ** 2, 0)).max()          # unit energy: wet comes out near 0 dB
pcm = (ir / np.abs(ir).max() * 32000).astype('<i2')
with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr); w.writeframes(pcm.tobytes())
print('peak-normalised IR written; energy scale', float(1 / np.abs(ir).max()))
