package GooGallery

import System

class World3DState {
    shared {
        private let InitEnemyX[]float64 = []float64{5.5, 10.5, 2.5, 7.5, 10.5, 2.5}
        private let InitEnemyY[]float64 = []float64{1.5, 1.5, 3.5, 4.5, 7.5, 10.5}
        private let InitEnemyTimers[]float64 = []float64{0.2, 0.6, 0.8, 0.4, 1.0, 0.7}
    }

    internal let MapRows[]uint32 = []uint32{
        0xFFFFu,
        0x8001u,
        0x8811u,
        0x8001u,
        0xFF7Fu,
        0x8001u,
        0x8811u,
        0x8001u,
        0xEFF7u,
        0x8001u,
        0x8811u,
        0x8001u,
        0xFF7Fu,
        0x8001u,
        0x8811u,
        0xFFFFu,
    }
    internal let EnemyX[]float64 = [6]float64{}
    internal let EnemyY[]float64 = [6]float64{}
    internal let EnemyAttackTimer[]float64 = [6]float64{}
    internal var CameraX float64
    internal var CameraY float64
    internal var CameraAngle float64
    internal var Health float64
    internal var Ammo int32
    internal var ReserveAmmo int32
    internal var DefeatedMask int32
    internal var Score int32
    internal var ReloadTimer float64
    internal var FireCooldown float64
    internal var DamageFlash float64
    internal var MuzzleTimer float64
    internal var HitFlash float64
    internal var DryFlash float64
    internal var Dead bool
    internal var Won bool
    internal var Elapsed float64

    public init() {
        Reset()
    }

    internal func Reset() {
        CameraX = 2.5
        CameraY = 1.5
        CameraAngle = 0
        Health = 100
        Ammo = 6
        ReserveAmmo = 24
        DefeatedMask = 0
        Score = 0
        ReloadTimer = 0
        FireCooldown = 0
        DamageFlash = 0
        MuzzleTimer = 0
        HitFlash = 0
        DryFlash = 0
        Dead = false
        Won = false
        Elapsed = 0
        Array.Copy(InitEnemyX, EnemyX, 6)
        Array.Copy(InitEnemyY, EnemyY, 6)
        Array.Copy(InitEnemyTimers, EnemyAttackTimer, 6)
    }

    internal func IsDefeated(index int32) bool -> (DefeatedMask & (1 << index)) != 0

    internal func IsTerminal() bool -> Dead || Won

    internal func ActiveEnemyCount() int32 -> 6 - int32.PopCount(DefeatedMask & 0x3F)
}
