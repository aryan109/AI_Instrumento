/**
 * Hybrid logical clock (Kulkarni et al.): a timestamp that follows the wall clock when it can, but
 * never goes backwards and always moves past anything it has seen. So an edit made after seeing a
 * remote edit always orders after it, even if this device's clock is behind (clock skew).
 * Format: `PPPPPPPPPPPPPPP-CCCCC-client` — compares correctly as a string.
 */
import type { Hlc } from './protocol';

const pad = (n: number, w: number) => String(n).padStart(w, '0');

export class HybridClock {
  private l = 0;
  private c = 0;
  constructor(
    private readonly client: string,
    private readonly wall: () => number = () => Date.now(),
  ) {}

  /** a stamp for a local event */
  now(): Hlc {
    const pt = Math.max(0, Math.floor(this.wall()));
    if (pt > this.l) {
      this.l = pt;
      this.c = 0;
    } else this.c++;
    return this.stamp();
  }

  /** move past a stamp received from another device */
  observe(remote: Hlc): void {
    const [lStr, cStr] = remote.split('-');
    const rl = Number(lStr);
    const rc = Number(cStr);
    const pt = Math.max(0, Math.floor(this.wall()));
    const l = Math.max(this.l, rl, pt);
    if (l === this.l && l === rl) this.c = Math.max(this.c, rc) + 1;
    else if (l === this.l) this.c++;
    else if (l === rl) this.c = rc + 1;
    else this.c = 0;
    this.l = l;
  }

  private stamp(): Hlc {
    return `${pad(this.l, 15)}-${pad(this.c, 5)}-${this.client}`;
  }
}
