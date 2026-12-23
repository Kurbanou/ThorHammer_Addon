import { world, system } from "@minecraft/server";

const MJOLNIR_ID = "custom:mjolnir";
const FLIGHT_COOLDOWN = 40; // 2 секунды
const flightCooldowns = new Map();

const KNOCKBACK_STRENGTH = 0.3; // ослабленное отбрасывание
const KNOCKBACK_UP = 0.1;

const BASE_DAMAGE = 5;
const SWEEP_PERCENT = 0.75; // 75% урона по площади
const AOE_DAMAGE = Math.round(BASE_DAMAGE * SWEEP_PERCENT); // 4

// Функция проверки, что цель можно отбрасывать
function isAttackable(entity) {
  return (
    entity.typeId !== "minecraft:player" &&
    entity.typeId !== "minecraft:villager_v2" &&
    entity.typeId !== "minecraft:iron_golem" &&
    entity.typeId !== "custom:villager_guard"
  );
}

// Удар по площади: отбрасывание + 75% урона соседям
world.afterEvents.entityHitEntity.subscribe((event) => {
  const { damagingEntity, hitEntity } = event;
  if (!damagingEntity || damagingEntity.typeId !== "minecraft:player") return;

  const equip = damagingEntity.getComponent("minecraft:equippable");
  if (!equip) return;

  const mainhand = equip.getEquipment("Mainhand");
  if (!mainhand || mainhand.typeId !== MJOLNIR_ID) return;

  const dim = hitEntity.dimension;
  const origin = hitEntity.location;

  // Цели в радиусе 4 блоков
  const targets = dim
    .getEntities({ location: origin, maxDistance: 4 })
    .filter(isAttackable);

  if (!targets.includes(hitEntity)) targets.push(hitEntity);

  for (const target of targets) {
    // Отбрасывание от центра удара
    const dir = {
      x: target.location.x - origin.x,
      y: 0.5,
      z: target.location.z - origin.z,
    };
    const len = Math.sqrt(dir.x * dir.x + dir.z * dir.z) || 1;

    target.applyImpulse({
      x: (dir.x / len) * KNOCKBACK_STRENGTH,
      y: KNOCKBACK_UP,
      z: (dir.z / len) * KNOCKBACK_STRENGTH,
    });

    // Урон по площади: 75% для всех, кроме основной цели
    if (target.id !== hitEntity.id) {
      target.applyDamage(AOE_DAMAGE, {
        cause: "entityAttack",
        damagingEntity,
      });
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

  // Проверка столкновений с блоками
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
