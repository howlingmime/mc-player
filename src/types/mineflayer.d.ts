import 'mineflayer';
import type { Entity } from 'prismarine-entity';

declare module 'mineflayer' {
  interface Bot {
    autoEat: {
      disableAuto(): void;
      enableAuto(): void;
      eat(): Promise<void>;
    };
    pvp: {
      attack(entity: Entity): void;
      stop(): void;
    };
    collectBlock: {
      collect(block: unknown): Promise<void>;
    };
  }
}
