package GooGallery

import System

class World3DSimulation {
    private let state World3DState

    public init(state World3DState) {
        this.state = state
    }

    internal func Step(dt float64, forward float64, strafe float64) {
        let b = Math.Clamp(dt, 0.0, 0.1)
        let dec = (v float64, r float64) -> Math.Max(v - b * r, 0.0)
        state.Elapsed += b
        state.FireCooldown = dec(state.FireCooldown, 1.0)
        state.DamageFlash = dec(state.DamageFlash, 2.8)
        state.MuzzleTimer = dec(state.MuzzleTimer, 7.0)
        state.HitFlash = dec(state.HitFlash, 3.0)
        state.DryFlash = dec(state.DryFlash, 4.0)
        if state.IsTerminal() {
            return
        }
        if state.ReloadTimer > 0.0 {
            state.ReloadTimer -= b
            if state.ReloadTimer <= 0.0 {
                let xfer = int32(Math.Min(6 - state.Ammo, state.ReserveAmmo))
                state.Ammo += xfer
                state.ReserveAmmo -= xfer
                state.ReloadTimer = 0.0
            }
        }
        if state.ReloadTimer <= 0.0 {
            let cx = Math.Cos(state.CameraAngle)
            let cy = Math.Sin(state.CameraAngle)
            let mx = cx * forward + cy * strafe
            let my = cy * forward - cx * strafe
            let len = Math.Sqrt(mx * mx + my * my)
            if len > 0.000001 {
                let sp = 2.35 * b / len
                if canOccupy(state.CameraX + mx * sp, state.CameraY, 0.20, -1) {
                    state.CameraX += mx * sp
                }
                if canOccupy(state.CameraX, state.CameraY + my * sp, 0.20, -1) {
                    state.CameraY += my * sp
                }
            }
            stepEnemies(b)
        }
        if state.Health <= 0.0 {
            state.Health = 0.0
            state.Dead = true
        }
    }

    internal func TryFire() bool {
        state.HitFlash = 0.0
        state.DryFlash = 0.0
        if state.IsTerminal() || state.ReloadTimer > 0.0 || state.FireCooldown > 0.0 {
            return false
        }
        if state.Ammo <= 0 {
            state.DryFlash = 1.0
            Reload()
            return false
        }
        state.Ammo--
        state.FireCooldown = 0.22
        state.MuzzleTimer = 0.13
        let dx = Math.Cos(state.CameraAngle)
        let dy = Math.Sin(state.CameraAngle)
        var best = wallDistance(state.CameraX, state.CameraY, dx, dy)
        var target = -1
        for i in 0 ... 6 {
            if state.IsDefeated(i) {
                continue
            }
            let rx = state.EnemyX[i] - state.CameraX
            let ry = state.EnemyY[i] - state.CameraY
            let depth = rx * dx + ry * dy
            if depth > 0.15 && depth < best && Math.Abs(-rx * dy + ry * dx) < 0.22 + depth * 0.012 {
                target = i
                best = depth
            }
        }
        if target >= 0 {
            state.DefeatedMask |= 1 << target
            state.Score += 100
            state.HitFlash = 1.0
            if state.ActiveEnemyCount() == 0 {
                state.Won = true
            }
        }
        return true
    }

    internal func Reload() {
        if !state.IsTerminal() && state.ReloadTimer <= 0.0 && state.Ammo < 6 && state.ReserveAmmo > 0 {
            state.ReloadTimer = 1.15
        }
    }

    internal func Reset() {
        state.Reset()
    }

    private func isWall(x int32, y int32) bool ->
    x < 0 || y < 0 || x >= 16 || y >= 16 || (state.MapRows[y] & (uint32(1) << x)) != 0u

    private func canOccupy(x float64, y float64, radius float64, ignored int32) bool {
        for dx in[]float64{0.0, -radius, radius} {
            for dy in[]float64{0.0, -radius, radius} {
                if isWall(int32(Math.Floor(x + dx)), int32(Math.Floor(y + dy))) {
                    return false
                }
            }
        }
        let minSq = (radius + 0.30) * (radius + 0.30)
        for i in 0 ... 6 {
            if i != ignored && !state.IsDefeated(i) {
                let dx = state.EnemyX[i] - x
                let dy = state.EnemyY[i] - y
                if dx * dx + dy * dy < minSq {
                    return false
                }
            }
        }
        return true
    }

    private func wallDistance(ox float64, oy float64, dx float64, dy float64) float64 {
        var mx = int32(Math.Floor(ox))
        var my = int32(Math.Floor(oy))
        let deltaX = 1.0 / Math.Max(Math.Abs(dx), 0.0001)
        let deltaY = 1.0 / Math.Max(Math.Abs(dy), 0.0001)
        let stepX = dx < 0.0 ? -1 : 1
        let stepY = dy < 0.0 ? -1 : 1
        var sideX = (dx < 0.0 ? ox - float64(mx) : float64(mx) + 1.0 - ox) * deltaX
        var sideY = (dy < 0.0 ? oy - float64(my) : float64(my) + 1.0 - oy) * deltaY
        for _ in 0 ... 56 {
            let hitX = sideX < sideY
            if hitX {
                sideX += deltaX
                mx += stepX
            } else {
                sideY += deltaY
                my += stepY
            }
            if isWall(mx, my) {
                return hitX ? Math.Max((float64(mx) - ox + (1.0 - float64(stepX)) * 0.5) / dx, 0.001)
                : Math.Max((float64(my) - oy + (1.0 - float64(stepY)) * 0.5) / dy, 0.001)
            }
        }
        return 64.0
    }

    private func stepEnemies(dt float64) {
        let moveE = (i int32, nx float64, ny float64) -> {
            if canOccupy(nx, state.EnemyY[i], 0.26, i) {
                state.EnemyX[i] = nx
            }
            if canOccupy(state.EnemyX[i], ny, 0.26, i) {
                state.EnemyY[i] = ny
            }
        }
        let aim = (i int32) -> {
            let dx = state.CameraX - state.EnemyX[i]
            let dy = state.CameraY - state.EnemyY[i]
            let d = Math.Sqrt(dx * dx + dy * dy)
            let s = Math.Max(d, 0.0001)
            return (dx / s, dy / s, d)
        }
        for i in 0 ... 6 {
            if state.IsDefeated(i) {
                continue
            }
            var a = aim(i)
            if a.Item3 > 1.75 {
                let stride = (0.18 + float64(i % 3) * 0.035) * dt
                let nx = state.EnemyX[i] + a.Item1 * stride
                let ny = state.EnemyY[i] + a.Item2 * stride
                moveE(i, nx, ny)
                if a.Item3 > 2.4 && !canOccupy(nx, ny, 0.26, i) {
                    let s = i % 2 == 0 ? 1.0 : -1.0
                    moveE(i, state.EnemyX[i] - a.Item2 * s * stride, state.EnemyY[i] + a.Item1 * s * stride)
                }
                a = aim(i)
            }
            if a.Item3 < 4.6 && wallDistance(state.EnemyX[i], state.EnemyY[i], a.Item1, a.Item2) >= a.Item3 - 0.08 {
                state.EnemyAttackTimer[i] -= dt
                if state.EnemyAttackTimer[i] <= 0.0 {
                    state.Health -= 5.0 + float64(i % 3) * 2.0
                    state.DamageFlash = 1.0
                    state.EnemyAttackTimer[i] = 0.85 + float64(i % 4) * 0.18
                }
            } else {
                state.EnemyAttackTimer[i] = Math.Min(state.EnemyAttackTimer[i] + dt * 0.25, 1.0)
            }
        }
    }
}
