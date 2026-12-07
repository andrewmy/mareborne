import { BUILD_STAMP } from 'virtual:build-info';
import { getMessages, type Locale } from '../i18n/index.ts';

/**
 * Corner build marker (YmdHis) + live reload indicator.
 * Display-only while running the latest build; becomes clickable once a newer dev-server build is detected.
 */
export class BuildBadge {
  private readonly badgeEl: HTMLButtonElement | null;
  private readonly loadedStamp: string;
  private locale: Locale;
  private nextStamp: string | null = null;
  private updateDetected = false;
  private pollHandle: number | null = null;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private lastFps = 0;

  private readonly onClickBound = (): void => {
    if (!this.updateDetected) return;
    window.location.reload();
  };

  constructor(initialLocale: Locale = 'en') {
    this.loadedStamp = BUILD_STAMP;
    this.locale = initialLocale;
    this.badgeEl = document.getElementById('build-badge') as HTMLButtonElement | null;
    if (!this.badgeEl) return;

    this.renderIdle();
    this.badgeEl.addEventListener('click', this.onClickBound);

    if (import.meta.hot) {
      import.meta.hot.on('mareborne:update', (payload: { stamp?: string }) => {
        if (payload?.stamp && payload.stamp !== this.loadedStamp) {
          this.markOutdated(payload.stamp);
        }
      });

      this.pollHandle = window.setInterval(() => {
        void this.checkServerStamp();
      }, 2500);
    }
  }

  private renderIdle(): void {
    if (!this.badgeEl) return;
    const t = getMessages(this.locale);
    this.badgeEl.classList.remove('needs-reload');
    this.badgeEl.textContent =
      this.lastFps > 0 ? `b${this.loadedStamp} · ${this.lastFps}fps` : `b${this.loadedStamp}`;
    this.badgeEl.title = t.buildTooltip(this.loadedStamp);
  }

  private markOutdated(nextStamp: string): void {
    if (this.updateDetected || !this.badgeEl) return;
    const t = getMessages(this.locale);
    this.updateDetected = true;
    this.nextStamp = nextStamp;
    this.badgeEl.classList.add('needs-reload');
    this.badgeEl.textContent = t.buildReloadLabel(nextStamp);
    this.badgeEl.title = t.buildReloadTooltip(nextStamp);
  }

  public setLocale(locale: Locale): void {
    this.locale = locale;
    if (!this.badgeEl) return;
    if (this.updateDetected && this.nextStamp) {
      const t = getMessages(this.locale);
      this.badgeEl.textContent = t.buildReloadLabel(this.nextStamp);
      this.badgeEl.title = t.buildReloadTooltip(this.nextStamp);
    } else {
      this.renderIdle();
    }
  }

  private async checkServerStamp(): Promise<void> {
    if (this.updateDetected || document.hidden) return;
    try {
      const res = await fetch('/__build-info', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { stamp?: string };
      if (data.stamp && data.stamp !== this.loadedStamp) {
        this.markOutdated(data.stamp);
      }
    } catch {
      // Ignore transient dev-server restart blips
    }
  }

  public updateFps(dt: number): void {
    if (this.updateDetected || !this.badgeEl || dt <= 0) return;
    this.fpsAccum += dt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.5) {
      const fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
      if (fps !== this.lastFps) {
        this.lastFps = fps;
        this.badgeEl.textContent = `b${this.loadedStamp} · ${fps}fps`;
      }
    }
  }

  public dispose(): void {
    if (this.pollHandle !== null) {
      window.clearInterval(this.pollHandle);
      this.pollHandle = null;
    }
    this.badgeEl?.removeEventListener('click', this.onClickBound);
  }
}
