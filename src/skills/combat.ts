import type { Entity } from 'prismarine-entity';
import type { Skill, SkillContext, SkillResult } from './index.js';

export class CombatSkills {
  private ctx: SkillContext;

  constructor(context: SkillContext) {
    this.ctx = context;
  }

  getSkills(): Skill[] {
    return [
      this.attack(),
      this.hunt(),
      this.defend(),
      this.equipWeapon(),
      this.equipArmor(),
    ];
  }

  private attack(): Skill {
    return {
      name: 'attack',
      description: 'Attack a specific entity',
      parameters: {
        entityName: { type: 'string', description: 'Entity name or type to attack', required: true },
      },
      execute: async (params): Promise<SkillResult> => {
        const { entityName } = params as { entityName: string };

        const entity = this.findEntity(entityName);
        if (!entity) {
          return { success: false, message: `No ${entityName} found nearby` };
        }

        await this.equipBestWeapon();

        try {
          this.ctx.bot.pvp.attack(entity);

          // Wait for combat to finish (entity dead or escaped)
          await new Promise<void>(resolve => {
            const checkInterval = setInterval(() => {
              if (!entity.isValid || (entity.health !== undefined && entity.health <= 0)) {
                clearInterval(checkInterval);
                this.ctx.bot.pvp.stop();
                resolve();
              }
            }, 500);

            // Timeout after 30 seconds
            setTimeout(() => {
              clearInterval(checkInterval);
              this.ctx.bot.pvp.stop();
              resolve();
            }, 30000);
          });

          return { success: true, message: `Attacked ${entityName}` };
        } catch (error) {
          return {
            success: false,
            message: `Failed to attack ${entityName}: ${error instanceof Error ? error.message : 'Unknown error'}`,
          };
        }
      },
    };
  }

  private hunt(): Skill {
    return {
      name: 'hunt',
      description: 'Hunt animals for food',
      parameters: {
        animalType: { type: 'string', description: 'Animal to hunt (e.g., pig, cow, chicken)' },
        count: { type: 'number', description: 'Number to hunt (default: 3)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { animalType, count = 3 } = params as { animalType?: string; count?: number };

        const validAnimals = ['pig', 'cow', 'chicken', 'sheep', 'rabbit'];
        const targetAnimals = animalType
          ? [animalType]
          : validAnimals;

        await this.equipBestWeapon();

        let hunted = 0;
        for (let i = 0; i < count * 2 && hunted < count; i++) {
          const animal = Object.values(this.ctx.bot.entities).find(e =>
            targetAnimals.includes(e.name || '') &&
            this.ctx.bot.entity.position.distanceTo(e.position) < 32
          );

          if (!animal) {
            break;
          }

          try {
            this.ctx.bot.pvp.attack(animal);

            // Wait for kill
            await new Promise<void>(resolve => {
              const check = setInterval(() => {
                if (!animal.isValid) {
                  clearInterval(check);
                  resolve();
                }
              }, 200);
              setTimeout(() => {
                clearInterval(check);
                resolve();
              }, 10000);
            });

            hunted++;
            this.ctx.bot.pvp.stop();

            // Small delay between hunts
            await new Promise(resolve => setTimeout(resolve, 1000));
          } catch {
            continue;
          }
        }

        return {
          success: hunted > 0,
          message: hunted > 0 ? `Hunted ${hunted} animals` : 'No animals found to hunt',
        };
      },
    };
  }

  private defend(): Skill {
    return {
      name: 'defend',
      description: 'Defend against nearby hostile mobs',
      parameters: {
        duration: { type: 'number', description: 'Defense duration in seconds (default: 30)' },
      },
      execute: async (params): Promise<SkillResult> => {
        const { duration = 30 } = params as { duration?: number };

        await this.equipBestWeapon();

        const hostileMobs = ['zombie', 'skeleton', 'spider', 'creeper', 'enderman', 'witch', 'drowned'];
        const startTime = Date.now();
        let mobsKilled = 0;

        while (Date.now() - startTime < duration * 1000) {
          const hostile = Object.values(this.ctx.bot.entities).find(e =>
            hostileMobs.includes(e.name || '') &&
            this.ctx.bot.entity.position.distanceTo(e.position) < 16
          );

          if (hostile) {
            try {
              this.ctx.bot.pvp.attack(hostile);

              await new Promise<void>(resolve => {
                const check = setInterval(() => {
                  if (!hostile.isValid) {
                    clearInterval(check);
                    mobsKilled++;
                    resolve();
                  }
                }, 200);
                setTimeout(() => {
                  clearInterval(check);
                  resolve();
                }, 15000);
              });

              this.ctx.bot.pvp.stop();
            } catch {
              // Continue defending
            }
          }

          await new Promise(resolve => setTimeout(resolve, 500));
        }

        return {
          success: true,
          message: `Defended for ${duration}s, killed ${mobsKilled} mobs`,
        };
      },
    };
  }

  private equipWeapon(): Skill {
    return {
      name: 'equipWeapon',
      description: 'Equip the best available weapon',
      parameters: {},
      execute: async (): Promise<SkillResult> => {
        const weapon = await this.equipBestWeapon();
        return {
          success: !!weapon,
          message: weapon ? `Equipped ${weapon.name}` : 'No weapons available',
        };
      },
    };
  }

  private equipArmor(): Skill {
    return {
      name: 'equipArmor',
      description: 'Equip the best available armor',
      parameters: {},
      execute: async (): Promise<SkillResult> => {
        const armorPieces = this.ctx.bot.inventory.items().filter(item =>
          item.name.includes('helmet') ||
          item.name.includes('chestplate') ||
          item.name.includes('leggings') ||
          item.name.includes('boots')
        );

        if (armorPieces.length === 0) {
          return { success: false, message: 'No armor available' };
        }

        let equipped = 0;
        for (const piece of armorPieces) {
          try {
            let slot: 'head' | 'torso' | 'legs' | 'feet' = 'head';
            if (piece.name.includes('helmet')) slot = 'head';
            else if (piece.name.includes('chestplate')) slot = 'torso';
            else if (piece.name.includes('leggings')) slot = 'legs';
            else if (piece.name.includes('boots')) slot = 'feet';

            await this.ctx.bot.equip(piece, slot);
            equipped++;
          } catch {
            continue;
          }
        }

        return {
          success: equipped > 0,
          message: `Equipped ${equipped} armor pieces`,
        };
      },
    };
  }

  private findEntity(name: string): Entity | undefined {
    return Object.values(this.ctx.bot.entities).find(e =>
      (e.name === name || e.type === name) &&
      this.ctx.bot.entity.position.distanceTo(e.position) < 32
    );
  }

  private async equipBestWeapon() {
    const weapons = this.ctx.bot.inventory.items().filter(item =>
      item.name.includes('sword') || item.name.includes('axe')
    );

    // Sort by material quality
    const materialOrder = ['netherite', 'diamond', 'iron', 'stone', 'wooden', 'golden'];
    weapons.sort((a, b) => {
      const aIdx = materialOrder.findIndex(m => a.name.includes(m));
      const bIdx = materialOrder.findIndex(m => b.name.includes(m));
      return aIdx - bIdx;
    });

    const bestWeapon = weapons[0];
    if (bestWeapon) {
      await this.ctx.bot.equip(bestWeapon, 'hand');
    }

    return bestWeapon;
  }
}
