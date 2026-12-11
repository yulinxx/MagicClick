import type { Topic } from '../model';
import type { Gameplay, ResolutionContext } from './contract';

export class GameplayRegistry {
  private readonly items: Gameplay[] = [];

  register(gameplay: Gameplay): void {
    if (this.items.some(g => g.id === gameplay.id)) {
      throw new Error(`Duplicate gameplay id: ${gameplay.id}`);
    }
    if (gameplay.interaction === 'slot') {
      const g = gameplay as Gameplay & { place?: unknown };
      if (typeof g.place !== 'function') {
        throw new Error(`Gameplay ${gameplay.id} declares slot interaction but has no place()`);
      }
    }
    if (gameplay.interaction === 'panel') {
      const g = gameplay as Gameplay & { panelView?: unknown; panelAction?: unknown };
      if (typeof g.panelView !== 'function' || typeof g.panelAction !== 'function') {
        throw new Error(`Gameplay ${gameplay.id} declares panel interaction but has no panelView()/panelAction()`);
      }
    }
    this.items.push(gameplay);
    this.items.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  }

  resolve(topic: Topic, ctx: ResolutionContext): Gameplay {
    for (const gameplay of this.items) {
      try {
        if (gameplay.supports(topic, ctx)) return gameplay;
      } catch {
        // supports() must not break resolution; treat as not supported.
      }
    }
    const fallback = this.byId('find');
    if (!fallback) throw new Error('No gameplay registered and no find fallback');
    return fallback;
  }

  byId(id: string): Gameplay | undefined {
    return this.items.find(g => g.id === id);
  }

  has(id: string): boolean {
    return !!this.byId(id);
  }

  all(): readonly Gameplay[] {
    return this.items.slice();
  }
}

export function createRegistry(): GameplayRegistry {
  return new GameplayRegistry();
}
