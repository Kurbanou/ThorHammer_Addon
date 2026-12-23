import { world, system } from "@minecraft/server";

const MJOLNIR_ID = "custom:mjolnir";
const FLIGHT_COOLDOWN = 40; // 2 секунды
const flightCooldowns = new Map();

const KNOCKBACK_STRENGTH = 0.8;
const KNOCKBACK_UP = 0.3;

const BASE_DAMAGE = 5;
const SWEEP_PERCENT = 0.75;
const AOE_DAMAGE = Math.round(BASE_DAMAGE * SWEEP_PERCENT); // 4

const RADIUS = 3; // радиус по горизонтали (X/Z)
const VIEW_DOT_MIN = 0.3; // сектор перед игроком (0.3 ≈ ±72°)

// Бьём по всем, кроме самого игрока
function isAttackable(entity, player) {
  return entity.id !== player.id;
}

// Удар по площади: только перед игроком, радиус 3 по горизонтали
world.afterEvents.entityHitEntity.subscribe((event) => {
  const { damagingEntity, hitEntity } = event;
  if (!damagingEntity || damagingEntity.typeId !== "minecraft:player") return;

  const equip = damagingEntity.getComponent("minecraft:equippable");
  const mainhand = equip?.getEquipment("Mainhand");
  if (!mainhand || mainhand.typeId !== MJOLNIR_ID) return;

  const dim = hitEntity.dimension;
  const origin = hitEntity.location;

  // Направление взгляда игрока (только X/Z)
  const view = damagingEntity.getViewDirection();
  const viewLen = Math.sqrt(view.x * view.x + view.z * view.z) || 1;
  const vx = view.x / viewLen;
  const vz = view.z / viewLen;

  const targets = dim.getEntities({
    location: origin,
    maxDistance: RADIUS + 1,
  });

  for (const target of targets) {
    if (!isAttackable(target, damagingEntity)) continue;

    // Горизонтальное расстояние от точки удара
    const dx = target.location.x - origin.x;
    const dz = target.location.z - origin.z;
    const distXZ = Math.sqrt(dx * dx + dz * dz);
    if (distXZ > RADIUS) continue;

    // Проверка сектора: цель должна быть перед игроком
    if (distXZ > 0.01) {
      const dot = (dx / distXZ) * vx + (dz / distXZ) * vz;
      if (dot < VIEW_DOT_MIN) continue;
    }

    // Отбрасывание от центра удара
    const dir = {
      x: dx,
      y: 0.5,
      z: dz,
    };
    const len = distXZ || 1;

    try {
      target.applyImpulse({
        x: (dir.x / len) * KNOCKBACK_STRENGTH,
        y: KNOCKBACK_UP,
        z: (dir.z / len) * KNOCKBACK_STRENGTH,
      });
    } catch (e) {}

    // Урон всем, кроме основной цели
    if (target.id !== hitEntity.id) {
      try {
        target.applyDamage(AOE_DAMAGE, { cause: "entityAttack" });
      } catch (e) {}
    }
  }
});

// Проверка столкновения только с блоками
function isCollidingWithBlock(player) {
  const dim = player.dimension;
  const loc = player.location;

  const offsets = [
    [0, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [1, 0, 0],
    [-1, 0, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];
  for (const [dx, dy, dz] of offsets) {
    const block = dim.getBlock({
      x: Math.floor(loc.x + dx),
      y: Math.floor(loc.y + dy),
      z: Math.floor(loc.z + dz),
    });
    if (block && !block.isAir && !block.isLiquid) {
      return true;
    }
  }
  return false;
}

// Полёт по правому клику (Тягун III × 2)
world.afterEvents.itemUse.subscribe((event) => {
  const { source: player, itemStack } = event;
  if (itemStack.typeId !== MJOLNIR_ID) return;

  const now = system.currentTick;
  const last = flightCooldowns.get(player.id) ?? -Infinity;
  if (now - last < FLIGHT_COOLDOWN) return;
  flightCooldowns.set(player.id, now);

  const view = player.getViewDirection();

  const equip = player.getComponent("minecraft:equippable");
  const chest = equip?.getEquipment("Chest");
  const hasElytra = chest?.typeId === "minecraft:elytra";

  if (hasElytra) {
    player.applyImpulse({
      x: view.x * 2.4,
      y: view.y * 1.2,
      z: view.z * 2.4,
    });
    player.dimension.playSound("random.explode", player.location);
    return;
  }

  let vy = view.y;
  if (vy < -0.3) vy = -0.1;

  const strength = 4.0;

  player.applyImpulse({
    x: view.x * strength,
    y: vy * strength + 0.4,
    z: view.z * strength,
  });

  player.addEffect("slow_falling", 120, { amplifier: 0, showParticles: false });
  player.dimension.playSound("random.explode", player.location);
  player.sendMessage("§bМьёльнир несёт вас вперёд!");

  let ticks = 0;
  const interval = system.runInterval(() => {
    ticks += 2;
    if (ticks > 20) {
      system.clearRun(interval);
      return;
    }

    if (isCollidingWithBlock(player)) {
      player.addEffect("slow_falling", 40, {
        amplifier: 0,
        showParticles: false,
      });
      system.clearRun(interval);
    }
  }, 2);
});
