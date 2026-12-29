"""Measures the rendered sounds (render.ts) and draws their spectrograms.

python3 scripts/sound/measure.py <folder of WAVs> [name prefix ...]
Prints per file: length (s), peak, RMS (dB), loudest 50 ms (dB), attack (ms from the first 5 % to the peak of the
envelope), spectral centroid (Hz), share of energy under 200 Hz and over 4 kHz, clipped samples; writes
<folder>/spec-<prefix>.png for the prefixes given.
"""
import glob, os, sys
import numpy as np
from scipy.io import wavfile
from scipy import signal

folder = sys.argv[1]


def load(path):
    sr, x = wavfile.read(path)
    return sr, x.astype(float) / 32767


def seems(sr, x):
    # As src/game/audio/dsp.ts loudness: the lows turned down.
    y = signal.sosfilt(signal.butter(2, 380, 'high', fs=sr, output='sos'), x)
    w = min(len(y), int(sr * 0.05))
    return 10 * np.log10(np.convolve(y**2, np.ones(w) / w, 'valid').max() + 1e-12)


def measure(sr, x):
    env = np.abs(x)
    k = max(1, int(sr * 0.0005))
    env = np.convolve(env, np.ones(k) / k, 'same')
    peak_i = int(np.argmax(env))
    start = int(np.argmax(env > 0.05 * env.max()))
    # Time from the start to 70 % of the envelope's peak.
    rise = int(np.argmax(env[start:] > 0.7 * env.max()))
    spec = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / sr)
    total = spec.sum() + 1e-12
    w = int(sr * 0.05)
    p = np.convolve(x**2, np.ones(w) / w, 'valid') if len(x) > w else np.array([np.mean(x**2)])
    over = np.nonzero(env > 0.01 * env.max())[0][-1] / sr
    return dict(len=over, peak=np.abs(x).max(), rms=10 * np.log10(np.mean(x**2) + 1e-12), loud=10 * np.log10(p.max() + 1e-12), attack=rise / sr * 1000,
                centroid=(f * spec).sum() / total, seems=seems(sr, x), low=spec[f < 200].sum() / total * 100, body=spec[(f >= 80) & (f < 250)].sum() / total * 100, high=spec[f > 4000].sum() / total * 100, clip=int((np.abs(x) > 0.999).sum()))


def main():
    names = sorted(p for p in glob.glob(os.path.join(folder, '*.*.wav')))
    print(f"{'sound':32}{'len':>6}{'peak':>6}{'rms':>7}{'loud':>7}{'seems':>7}{'att ms':>8}{'centr':>7}{'<200%':>7}{'80-250':>7}{'>4k%':>6}{'clip':>5}")
    for p in names:
        m = measure(*load(p))
        print(f"{os.path.basename(p)[:-4]:32}{m['len']:6.2f}{m['peak']:6.2f}{m['rms']:7.1f}{m['loud']:7.1f}{m['seems']:7.1f}{m['attack']:8.1f}{m['centroid']:7.0f}{m['low']:7.0f}{m['body']:7.0f}{m['high']:6.1f}{m['clip']:5d}")
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    for prefix in sys.argv[2:]:
        files = [p for p in names if os.path.basename(p).startswith(prefix)]
        cols = 5
        rows = -(-len(files) // cols)
        fig, axes = plt.subplots(rows * 2, cols, figsize=(cols * 3.6, rows * 3.6), squeeze=False, gridspec_kw={'height_ratios': [1, 2.4] * rows})
        for a in axes.flat:
            a.axis('off')
        for i, p in enumerate(files):
            sr, x = load(p)
            r, c = divmod(i, cols)
            a = axes[r * 2][c]
            a.axis('on')
            a.plot(np.arange(len(x)) / sr, x, lw=0.4)
            a.set_title(os.path.basename(p)[:-4], fontsize=8)
            a.set_ylim(-1, 1)
            a.set_xlim(0, len(x) / sr)
            a.tick_params(labelsize=5)
            a = axes[r * 2 + 1][c]
            a.axis('on')
            f, t, s = signal.spectrogram(x, sr, nperseg=512, noverlap=448, nfft=1024)
            a.pcolormesh(t, f, 10 * np.log10(s + 1e-10), vmin=-85, vmax=-25, cmap='magma', shading='auto')
            a.set_yscale('symlog', linthresh=500)
            a.set_ylim(40, sr / 2)
            a.tick_params(labelsize=5)
        fig.tight_layout()
        fig.savefig(os.path.join(folder, f'spec-{prefix.strip(".")}.png'), dpi=75)
        plt.close(fig)


main()
