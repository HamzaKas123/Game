const app = getApp()

Page({
    data: {
        score: 0,
        level: 1,
        gameOver: false,
        gameStarted: false,
        highScore: 0
    },

    onLoad() {
        // Load high score from storage
        const highScore = wx.getStorageSync('highScore') || 0
        this.setData({ highScore })
        this.initGame()
    },

    onUnload() {
        this.stopGame()
    },

    initGame() {
        const query = wx.createSelectorQuery()
        query.select('#gameCanvas')
            .fields({ node: true, size: true })
            .exec((res) => {
                const canvas = res[0].node
                const ctx = canvas.getContext('2d')

                const dpr = wx.getSystemInfoSync().pixelRatio
                canvas.width = res[0].width * dpr
                canvas.height = res[0].height * dpr
                ctx.scale(dpr, dpr)

                this.canvas = canvas
                this.ctx = ctx
                this.dpr = dpr
                this.screenWidth = res[0].width
                this.screenHeight = res[0].height

                this.initStars()
                // Don't auto-start, wait for user to tap Start
                this.showStartScreen()
            })
    },

    showStartScreen() {
        this.isPlaying = false
        this.setData({ gameStarted: false, gameOver: false })
        // Render background animation
        this.renderStartScreen()
    },

    renderStartScreen() {
        if (this.data.gameStarted) return
        if (!this.ctx || !this.stars) return

        const ctx = this.ctx
        const w = this.screenWidth
        const h = this.screenHeight
        const now = Date.now()

        // Background gradient
        const gradient = ctx.createLinearGradient(0, 0, 0, h)
        gradient.addColorStop(0, '#0a0a1a')
        gradient.addColorStop(0.5, '#0d1030')
        gradient.addColorStop(1, '#1a0a20')
        ctx.fillStyle = gradient
        ctx.fillRect(0, 0, w, h)

        // Animate stars
        this.stars.forEach(star => {
            star.y += star.speed * 0.3
            star.brightness = 0.5 + 0.5 * Math.sin(now / 500 + star.x)
            if (star.y > h) {
                star.y = 0
                star.x = Math.random() * w
            }
            ctx.globalAlpha = star.brightness
            ctx.fillStyle = '#ffffff'
            ctx.beginPath()
            ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2)
            ctx.fill()
        })
        ctx.globalAlpha = 1

        // Draw Title "SPACE"
        ctx.shadowBlur = 30
        ctx.shadowColor = '#00ccff'
        ctx.fillStyle = '#00ccff'
        ctx.font = 'bold 48px Arial'
        ctx.textAlign = 'center'
        ctx.fillText('SPACE', w / 2, h / 2 - 80)

        // Draw Title "SHOOTER"
        ctx.shadowColor = '#ff6600'
        ctx.fillStyle = '#ff6600'
        ctx.font = 'bold 40px Arial'
        ctx.fillText('SHOOTER', w / 2, h / 2 - 30)
        ctx.shadowBlur = 0

        // Draw instructions
        ctx.fillStyle = 'rgba(255, 255, 255, 0.6)'
        ctx.font = '14px Arial'
        ctx.fillText('Touch to move • Auto-fire enabled', w / 2, h / 2 + 20)

        // Draw START button
        const btnY = h / 2 + 80
        const btnWidth = 160
        const btnHeight = 50

        // Button glow
        ctx.shadowBlur = 20
        ctx.shadowColor = '#00cc66'

        // Button background (simple rect - roundRect not supported in all versions)
        ctx.fillStyle = '#00cc66'
        ctx.fillRect(w / 2 - btnWidth / 2, btnY - btnHeight / 2, btnWidth, btnHeight)
        ctx.shadowBlur = 0

        // Button text
        ctx.fillStyle = '#ffffff'
        ctx.font = 'bold 20px Arial'
        ctx.fillText('START GAME', w / 2, btnY + 7)

        // Store button bounds for click detection
        this.startButtonBounds = {
            x: w / 2 - btnWidth / 2,
            y: btnY - btnHeight / 2,
            width: btnWidth,
            height: btnHeight
        }

        // Draw high score if exists
        if (this.data.highScore > 0) {
            ctx.fillStyle = '#ffcc00'
            ctx.font = '16px Arial'
            ctx.fillText('Best Score: ' + this.data.highScore, w / 2, h / 2 + 150)
        }

        this.startScreenAnimId = this.canvas.requestAnimationFrame(() => {
            this.renderStartScreen()
        })
    },

    beginGame() {
        this.setData({ gameStarted: true })
        this.startGame()
    },

    initStars() {
        this.stars = []
        for (let i = 0; i < 80; i++) {
            this.stars.push({
                x: Math.random() * this.screenWidth,
                y: Math.random() * this.screenHeight,
                size: Math.random() * 2 + 0.5,
                speed: Math.random() * 2 + 1,
                brightness: Math.random()
            })
        }
    },

    startGame() {
        this.setData({ score: 0, level: 1, gameOver: false })

        // Player
        this.player = {
            x: this.screenWidth / 2,
            y: this.screenHeight - 100,
            width: 50,
            height: 60,
            speed: 8,
            engineFlame: 0
        }

        // Track total kills for color change
        this.totalKills = 0

        this.bullets = []
        this.enemies = []
        this.particles = []
        this.powerUps = []
        this.enemyBombs = [] // Bombs thrown by enemies at level 5+

        // Game state
        this.lastEnemySpawnTime = 0
        this.enemySpawnInterval = 1200
        this.baseEnemySpeed = 1.5
        this.isPlaying = true
        this.isTouching = false
        this.lastFrameTime = Date.now()
        this.lastShootTime = 0
        this.shootInterval = 150 // Auto-fire rate (ms)
        this.killStreak = 0
        this.lastKillTime = 0
        this.comboMultiplier = 1

        // Power-up states
        this.multiShot = false
        this.multiShotEndTime = 0
        this.shieldActive = false
        this.shieldEndTime = 0

        // Level-up animation state
        this.isLevelingUp = false
        this.levelUpStartTime = 0
        this.levelUpDuration = 1500 // 1.5 seconds fast animation
        this.currentLevel = 1
        this.lastLevelUpTime = Date.now() // Track when last level-up occurred
        this.minLevelUpInterval = 110000 // 1 minute 50 seconds (110 seconds) minimum between levels

        this.gameLoop()
    },

    // Get difficulty based on current level - gradual scaling
    getDifficulty() {
        const level = this.data.level || 1

        // Gradual speed multiplier: starts at 1.0, increases by 0.1 per level
        const speedMultiplier = 1.0 + (level - 1) * 0.1

        // Gradual spawn interval: starts at 1500ms, decreases by 100ms per level (min 400ms)
        const spawnInterval = Math.max(400, 1500 - (level - 1) * 100)

        // Difficulty name and color based on level ranges
        let name, color
        if (level <= 2) {
            name = 'EASY'
            color = '#00ff00'
        } else if (level <= 4) {
            name = 'MEDIUM'
            color = '#ffff00'
        } else if (level <= 6) {
            name = 'HARD'
            color = '#ff6600'
        } else if (level <= 8) {
            name = 'VERY HARD'
            color = '#ff3300'
        } else {
            name = 'INSANE'
            color = '#ff0000'
        }

        return { name, color, speedMultiplier, spawnInterval }
    },

    stopGame() {
        this.isPlaying = false
        this.isTouching = false
        if (this.animationId) {
            this.canvas.cancelAnimationFrame(this.animationId)
        }
    },

    restartGame() {
        this.stopGame()
        this.startGame()
    },

    gameLoop() {
        // Keep the loop running even during game over (for rendering)
        const now = Date.now()
        const dt = (now - this.lastFrameTime) / 1000
        this.lastFrameTime = now

        // Handle level-up animation
        if (this.isLevelingUp) {
            this.render()
            this.drawLevelUpAnimation(now)

            // Check if animation is complete
            if (now - this.levelUpStartTime >= this.levelUpDuration) {
                this.isLevelingUp = false
            }
        } else if (this.isPlaying && !this.data.gameOver) {
            this.update(dt, now)
            this.render()
        } else {
            this.render()
        }

        // If game over, draw the game over screen on top
        if (this.data.gameOver) {
            this.drawGameOverScreen()
        }

        this.animationId = this.canvas.requestAnimationFrame(() => {
            this.gameLoop()
        })
    },

    drawLevelUpAnimation(now) {
        const ctx = this.ctx
        const w = this.screenWidth
        const h = this.screenHeight
        const elapsed = now - this.levelUpStartTime
        const progress = Math.min(elapsed / this.levelUpDuration, 1)

        // ===== EASING FUNCTIONS =====
        const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3)
        const easeInOutCubic = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

        // ===== PHASE CALCULATION =====
        // Phase 1 (0-20%): Fade in + expanding rings
        // Phase 2 (20-80%): Main display with scaling
        // Phase 3 (80-100%): Fade out
        let fadeAlpha = 1
        if (progress < 0.2) {
            fadeAlpha = easeOutCubic(progress / 0.2)
        } else if (progress > 0.8) {
            fadeAlpha = 1 - easeOutCubic((progress - 0.8) / 0.2)
        }

        // ===== BACKGROUND OVERLAY =====
        ctx.fillStyle = `rgba(0, 0, 20, ${0.85 * fadeAlpha})`
        ctx.fillRect(0, 0, w, h)

        // ===== ANIMATED EXPANDING RINGS =====
        const numRings = 4
        for (let i = 0; i < numRings; i++) {
            const ringProgress = (progress * 2 + i * 0.25) % 1
            const ringRadius = ringProgress * Math.max(w, h)
            const ringAlpha = (1 - ringProgress) * 0.3 * fadeAlpha

            ctx.strokeStyle = `rgba(255, 200, 0, ${ringAlpha})`
            ctx.lineWidth = 3
            ctx.beginPath()
            ctx.arc(w / 2, h / 2, ringRadius, 0, Math.PI * 2)
            ctx.stroke()
        }

        // ===== SPACECRAFT SCALING ANIMATION =====
        let scale = 1
        if (progress >= 0.2 && progress <= 0.8) {
            const scaleProgress = (progress - 0.2) / 0.6
            if (scaleProgress < 0.5) {
                scale = 1 + easeInOutCubic(scaleProgress * 2) * 0.5
            } else {
                scale = 1.5 - easeInOutCubic((scaleProgress - 0.5) * 2) * 0.5
            }
        }

        ctx.save()
        ctx.globalAlpha = fadeAlpha
        ctx.translate(this.player.x, this.player.y)
        ctx.scale(scale, scale)
        ctx.translate(-this.player.x, -this.player.y)

        // Fire aura around spacecraft
        const auraRadius = 50 + Math.sin(now / 80) * 10
        const auraGradient = ctx.createRadialGradient(
            this.player.x, this.player.y, 15,
            this.player.x, this.player.y, auraRadius
        )
        auraGradient.addColorStop(0, 'rgba(255, 180, 0, 0.9)')
        auraGradient.addColorStop(0.4, 'rgba(255, 100, 0, 0.5)')
        auraGradient.addColorStop(1, 'rgba(255, 50, 0, 0)')
        ctx.fillStyle = auraGradient
        ctx.beginPath()
        ctx.arc(this.player.x, this.player.y, auraRadius, 0, Math.PI * 2)
        ctx.fill()

        this.drawSpaceship(ctx, this.player.x, this.player.y)
        ctx.restore()

        // ===== ORBITING PARTICLES =====
        ctx.globalAlpha = fadeAlpha
        for (let i = 0; i < 12; i++) {
            const angle = (Math.PI * 2 / 12) * i + now / 300
            const dist = 70 + Math.sin(now / 150 + i) * 15
            const px = this.player.x + Math.cos(angle) * dist
            const py = this.player.y + Math.sin(angle) * dist
            const size = 4 + Math.sin(now / 100 + i * 2) * 2
            const hue = 30 + Math.sin(now / 120 + i) * 25

            ctx.fillStyle = `hsl(${hue}, 100%, 55%)`
            ctx.shadowBlur = 12
            ctx.shadowColor = `hsl(${hue}, 100%, 50%)`
            ctx.beginPath()
            ctx.arc(px, py, size, 0, Math.PI * 2)
            ctx.fill()
        }
        ctx.shadowBlur = 0
        ctx.globalAlpha = 1

        // ===== TEXT DISPLAY =====
        ctx.save()
        ctx.globalAlpha = fadeAlpha

        const difficulty = this.getDifficulty()
        const centerY = h / 2 - 80

        // "LEVEL COMPLETE" or "LEVEL UP" banner
        ctx.shadowBlur = 25
        ctx.shadowColor = '#ffd700'
        ctx.fillStyle = '#ffd700'
        ctx.font = 'bold 42px Arial'
        ctx.textAlign = 'center'
        ctx.fillText('LEVEL UP!', w / 2, centerY)

        // Level number with big emphasis
        ctx.shadowBlur = 20
        ctx.shadowColor = '#ffffff'
        ctx.fillStyle = '#ffffff'
        ctx.font = 'bold 64px Arial'
        ctx.fillText('LEVEL ' + this.data.level, w / 2, centerY + 70)

        // Difficulty indicator
        ctx.shadowBlur = 15
        ctx.shadowColor = difficulty.color
        ctx.fillStyle = difficulty.color
        ctx.font = 'bold 28px Arial'
        ctx.fillText(difficulty.name, w / 2, centerY + 120)

        // ===== PROGRESS BAR =====
        const barWidth = 200
        const barHeight = 8
        const barX = (w - barWidth) / 2
        const barY = centerY + 160

        // Bar background
        ctx.fillStyle = 'rgba(255, 255, 255, 0.2)'
        ctx.fillRect(barX, barY, barWidth, barHeight)

        // Bar fill
        ctx.fillStyle = '#ffd700'
        ctx.shadowBlur = 10
        ctx.shadowColor = '#ffd700'
        ctx.fillRect(barX, barY, barWidth * progress, barHeight)

        // "GET READY" text
        ctx.shadowBlur = 0
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)'
        ctx.font = '18px Arial'
        if (progress < 0.9) {
            ctx.fillText('GET READY...', w / 2, barY + 35)
        } else {
            ctx.fillStyle = '#00ff00'
            ctx.font = 'bold 20px Arial'
            ctx.fillText('GO!', w / 2, barY + 35)
        }

        ctx.restore()
    },

    drawGameOverScreen() {
        const ctx = this.ctx
        const w = this.screenWidth
        const h = this.screenHeight

        // Semi-transparent overlay
        ctx.fillStyle = 'rgba(0, 0, 0, 0.75)'
        ctx.fillRect(0, 0, w, h)

        // Game Over Title
        ctx.shadowBlur = 30
        ctx.shadowColor = '#ff4444'
        ctx.fillStyle = '#ff4444'
        ctx.font = 'bold 48px Arial'
        ctx.textAlign = 'center'
        ctx.fillText('GAME OVER', w / 2, h / 2 - 80)
        ctx.shadowBlur = 0

        // Final Score
        ctx.fillStyle = '#00ffcc'
        ctx.font = 'bold 32px Arial'
        ctx.fillText('Score: ' + this.data.score, w / 2, h / 2 - 20)

        // Level
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)'
        ctx.font = '20px Arial'
        ctx.fillText('Level Reached: ' + this.data.level, w / 2, h / 2 + 20)

        // New High Score message
        if (this.data.score >= this.data.highScore && this.data.score > 0) {
            ctx.fillStyle = '#ffcc00'
            ctx.font = 'bold 24px Arial'
            ctx.fillText('NEW HIGH SCORE!', w / 2, h / 2 + 60)
        }

        // Restart Button
        const btnY = h / 2 + 130
        const btnWidth = 180
        const btnHeight = 50

        ctx.shadowBlur = 15
        ctx.shadowColor = '#00cc66'
        ctx.fillStyle = '#00cc66'
        ctx.fillRect(w / 2 - btnWidth / 2, btnY - btnHeight / 2, btnWidth, btnHeight)
        ctx.shadowBlur = 0

        ctx.fillStyle = '#ffffff'
        ctx.font = 'bold 22px Arial'
        ctx.fillText('PLAY AGAIN', w / 2, btnY + 8)

        // Store button bounds
        this.restartButtonBounds = {
            x: w / 2 - btnWidth / 2,
            y: btnY - btnHeight / 2,
            width: btnWidth,
            height: btnHeight
        }
    },

    update(dt, now) {
        if (this.data.gameOver) return

        // Update engine flame animation
        this.player.engineFlame = (this.player.engineFlame + dt * 10) % 1

        // Auto-fire while touching
        if (this.isTouching && now - this.lastShootTime > this.shootInterval) {
            this.shoot()
            this.lastShootTime = now
        }

        // Update Stars (parallax effect)
        this.stars.forEach(star => {
            star.y += star.speed
            star.brightness = 0.5 + 0.5 * Math.sin(now / 500 + star.x)
            if (star.y > this.screenHeight) {
                star.y = 0
                star.x = Math.random() * this.screenWidth
            }
        })

        // Spawn Enemies
        if (now - this.lastEnemySpawnTime > this.enemySpawnInterval) {
            this.spawnEnemy()
            this.lastEnemySpawnTime = now
        }

        // Spawn Power-ups occasionally
        if (Math.random() < 0.001 * this.data.level) {
            this.spawnPowerUp()
        }

        // Check power-up expiration
        if (this.multiShot && now > this.multiShotEndTime) {
            this.multiShot = false
        }
        if (this.shieldActive && now > this.shieldEndTime) {
            this.shieldActive = false
        }

        // Update combo
        if (now - this.lastKillTime > 2000) {
            this.killStreak = 0
            this.comboMultiplier = 1
        }

        // Update Bullets
        for (let i = this.bullets.length - 1; i >= 0; i--) {
            const b = this.bullets[i]
            b.y -= b.speed
            if (b.y < -20) this.bullets.splice(i, 1)
        }

        // Update Enemies
        for (let i = this.enemies.length - 1; i >= 0; i--) {
            const e = this.enemies[i]
            e.y += e.speed

            // Wobble movement for some enemies
            if (e.type === 'fast') {
                e.x += Math.sin(now / 200 + e.wobbleOffset) * 2
            }

            // Enemies throw bombs at level 5+
            if (this.data.level >= 5 && Math.random() < 0.003) {
                this.spawnEnemyBomb(e.x, e.y)
            }

            // Hit Player
            if (!this.shieldActive && this.checkCollision(this.player, e)) {
                this.triggerGameOver()
                return
            }

            // Hit Bottom
            if (e.y > this.screenHeight + 50) {
                this.enemies.splice(i, 1)
                // Penalty: lose combo
                this.killStreak = 0
                this.comboMultiplier = 1
            }
        }

        // Update Enemy Bombs
        for (let i = this.enemyBombs.length - 1; i >= 0; i--) {
            const bomb = this.enemyBombs[i]
            bomb.y += bomb.speed
            bomb.rotation += 0.1

            // Bomb hits player
            if (!this.shieldActive && this.checkCollision(this.player, bomb)) {
                this.spawnExplosion(bomb.x, bomb.y, '#ff6600')
                this.enemyBombs.splice(i, 1)
                this.triggerGameOver()
                return
            }

            // Bomb goes off screen
            if (bomb.y > this.screenHeight + 30) {
                this.enemyBombs.splice(i, 1)
            }
        }

        // Update Power-ups
        for (let i = this.powerUps.length - 1; i >= 0; i--) {
            const p = this.powerUps[i]
            p.y += 2
            p.rotation = (p.rotation || 0) + dt * 3

            if (this.checkCollision(this.player, p)) {
                this.activatePowerUp(p.type)
                this.powerUps.splice(i, 1)
            } else if (p.y > this.screenHeight + 30) {
                this.powerUps.splice(i, 1)
            }
        }

        // Update Particles
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i]
            p.x += p.vx
            p.y += p.vy
            p.life -= dt
            p.vy += 50 * dt // Gravity
            if (p.life <= 0) this.particles.splice(i, 1)
        }

        // Collision: Bullet vs Enemy
        for (let i = this.bullets.length - 1; i >= 0; i--) {
            for (let j = this.enemies.length - 1; j >= 0; j--) {
                if (!this.bullets[i] || !this.enemies[j]) continue
                const b = this.bullets[i]
                const e = this.enemies[j]

                if (this.checkCollision(b, e)) {
                    // Spawn explosion particles
                    this.spawnExplosion(e.x, e.y, e.color)

                    this.bullets.splice(i, 1)
                    this.enemies.splice(j, 1)
                    this.onEnemyKilled(e)
                    break
                }
            }
        }
    },

    drawPlanets(ctx, w, h, now) {
        // Large planet (gas giant with rings) - top right
        const planet1X = w * 0.8
        const planet1Y = h * 0.15
        const planet1Radius = 50

        // Planet glow
        ctx.shadowBlur = 30
        ctx.shadowColor = '#6633aa'

        // Planet body gradient
        const planetGradient = ctx.createRadialGradient(
            planet1X - 15, planet1Y - 15, 5,
            planet1X, planet1Y, planet1Radius
        )
        planetGradient.addColorStop(0, '#aa7799')
        planetGradient.addColorStop(0.5, '#775588')
        planetGradient.addColorStop(1, '#443366')
        ctx.fillStyle = planetGradient
        ctx.beginPath()
        ctx.arc(planet1X, planet1Y, planet1Radius, 0, Math.PI * 2)
        ctx.fill()

        // Planet bands (horizontal stripes)
        ctx.globalAlpha = 0.3
        ctx.fillStyle = '#553355'
        for (let i = -3; i <= 3; i++) {
            const bandY = planet1Y + i * 12
            const bandWidth = Math.sqrt(planet1Radius * planet1Radius - (i * 12) * (i * 12)) * 2
            if (bandWidth > 0) {
                ctx.fillRect(planet1X - bandWidth / 2, bandY - 3, bandWidth, 4)
            }
        }
        ctx.globalAlpha = 1

        // Planet ring
        ctx.strokeStyle = 'rgba(200, 180, 160, 0.6)'
        ctx.lineWidth = 8
        ctx.shadowBlur = 10
        ctx.shadowColor = '#aa9988'
        ctx.beginPath()
        ctx.ellipse(planet1X, planet1Y, planet1Radius + 25, 12, 0.3, 0, Math.PI * 2)
        ctx.stroke()

        // Inner ring
        ctx.strokeStyle = 'rgba(180, 160, 140, 0.4)'
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.ellipse(planet1X, planet1Y, planet1Radius + 15, 8, 0.3, 0, Math.PI * 2)
        ctx.stroke()

        // Smaller moon - top left
        const moon1X = w * 0.15
        const moon1Y = h * 0.25
        const moon1Radius = 25

        ctx.shadowBlur = 15
        ctx.shadowColor = '#aaaacc'

        const moonGradient = ctx.createRadialGradient(
            moon1X - 8, moon1Y - 8, 3,
            moon1X, moon1Y, moon1Radius
        )
        moonGradient.addColorStop(0, '#ccccdd')
        moonGradient.addColorStop(0.7, '#8888aa')
        moonGradient.addColorStop(1, '#555577')
        ctx.fillStyle = moonGradient
        ctx.beginPath()
        ctx.arc(moon1X, moon1Y, moon1Radius, 0, Math.PI * 2)
        ctx.fill()

        // Moon craters
        ctx.fillStyle = 'rgba(80, 80, 100, 0.4)'
        ctx.beginPath()
        ctx.arc(moon1X - 8, moon1Y + 5, 6, 0, Math.PI * 2)
        ctx.fill()
        ctx.beginPath()
        ctx.arc(moon1X + 10, moon1Y - 3, 4, 0, Math.PI * 2)
        ctx.fill()
        ctx.beginPath()
        ctx.arc(moon1X + 3, moon1Y + 12, 3, 0, Math.PI * 2)
        ctx.fill()

        // Distant small planet - bottom left
        const planet2X = w * 0.1
        const planet2Y = h * 0.7
        const planet2Radius = 15

        ctx.shadowBlur = 10
        ctx.shadowColor = '#ff6644'

        const planet2Gradient = ctx.createRadialGradient(
            planet2X - 5, planet2Y - 5, 2,
            planet2X, planet2Y, planet2Radius
        )
        planet2Gradient.addColorStop(0, '#ff9966')
        planet2Gradient.addColorStop(1, '#aa4422')
        ctx.fillStyle = planet2Gradient
        ctx.beginPath()
        ctx.arc(planet2X, planet2Y, planet2Radius, 0, Math.PI * 2)
        ctx.fill()

        ctx.shadowBlur = 0
    },

    render() {
        const ctx = this.ctx
        const w = this.screenWidth
        const h = this.screenHeight
        const now = Date.now()

        // Background gradient - unique color for each level
        const gradient = ctx.createLinearGradient(0, 0, 0, h)
        const level = this.data.level || 1

        if (level === 1) {
            // Level 1: Deep blue space
            gradient.addColorStop(0, '#0a0a1a')
            gradient.addColorStop(0.5, '#0d1030')
            gradient.addColorStop(1, '#1a0a20')
        } else if (level === 2) {
            // Level 2: Teal/cyan nebula
            gradient.addColorStop(0, '#051a1a')
            gradient.addColorStop(0.5, '#0a2a2a')
            gradient.addColorStop(1, '#051515')
        } else if (level === 3) {
            // Level 3: Green aurora
            gradient.addColorStop(0, '#0a1a0a')
            gradient.addColorStop(0.5, '#0d2a15')
            gradient.addColorStop(1, '#051a0a')
        } else if (level === 4) {
            // Level 4: Golden sunset
            gradient.addColorStop(0, '#1a1005')
            gradient.addColorStop(0.5, '#2a1a0a')
            gradient.addColorStop(1, '#1a0a05')
        } else if (level === 5) {
            // Level 5: Purple nebula
            gradient.addColorStop(0, '#1a0520')
            gradient.addColorStop(0.5, '#2a0a35')
            gradient.addColorStop(1, '#150520')
        } else if (level === 6) {
            // Level 6: Red inferno
            gradient.addColorStop(0, '#1a0505')
            gradient.addColorStop(0.5, '#2a0a0a')
            gradient.addColorStop(1, '#150505')
        } else {
            // Level 7+: Dark void with hints of all colors
            gradient.addColorStop(0, '#0a0510')
            gradient.addColorStop(0.3, '#100a15')
            gradient.addColorStop(0.6, '#0a0a0a')
            gradient.addColorStop(1, '#050508')
        }
        ctx.fillStyle = gradient
        ctx.fillRect(0, 0, w, h)

        // Draw Stars with twinkle
        this.stars.forEach(star => {
            ctx.globalAlpha = star.brightness
            ctx.fillStyle = '#ffffff'
            ctx.beginPath()
            ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2)
            ctx.fill()
        })
        ctx.globalAlpha = 1

        // Draw Particles
        this.particles.forEach(p => {
            ctx.globalAlpha = p.life / p.maxLife
            ctx.fillStyle = p.color
            ctx.beginPath()
            ctx.arc(p.x, p.y, p.size * (p.life / p.maxLife), 0, Math.PI * 2)
            ctx.fill()
        })
        ctx.globalAlpha = 1

        // Draw Power-ups
        this.powerUps.forEach(p => {
            ctx.save()
            ctx.translate(p.x, p.y)
            ctx.rotate(p.rotation || 0)

            ctx.fillStyle = p.color
            ctx.shadowBlur = 15
            ctx.shadowColor = p.color
            ctx.beginPath()
            ctx.arc(0, 0, 15, 0, Math.PI * 2)
            ctx.fill()

            ctx.fillStyle = '#fff'
            ctx.font = 'bold 16px Arial'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.fillText(p.icon, 0, 0)
            ctx.shadowBlur = 0
            ctx.restore()
        })

        // Draw Player with engine flame
        this.drawSpaceship(ctx, this.player.x, this.player.y)

        // Draw Shield if active
        if (this.shieldActive) {
            ctx.strokeStyle = '#00ffff'
            ctx.lineWidth = 3
            ctx.shadowBlur = 20
            ctx.shadowColor = '#00ffff'
            ctx.beginPath()
            ctx.arc(this.player.x, this.player.y, 40, 0, Math.PI * 2)
            ctx.stroke()
            ctx.shadowBlur = 0
        }

        // Draw Bullets with glow
        this.bullets.forEach(b => {
            ctx.shadowBlur = 10
            ctx.shadowColor = '#00ffcc'
            ctx.fillStyle = '#00ffcc'
            ctx.fillRect(b.x - 2, b.y - 8, 4, 16)
            ctx.shadowBlur = 0
        })

        // Draw Enemies
        this.enemies.forEach(e => {
            this.drawEnemy(ctx, e)
        })

        // Draw Enemy Bombs
        this.enemyBombs.forEach(bomb => {
            ctx.save()
            ctx.translate(bomb.x, bomb.y)
            ctx.rotate(bomb.rotation)

            // Bomb body (dark circle)
            ctx.fillStyle = '#333333'
            ctx.shadowBlur = 10
            ctx.shadowColor = '#ff3300'
            ctx.beginPath()
            ctx.arc(0, 0, 10, 0, Math.PI * 2)
            ctx.fill()

            // Bomb highlight
            ctx.fillStyle = '#555555'
            ctx.beginPath()
            ctx.arc(-3, -3, 4, 0, Math.PI * 2)
            ctx.fill()

            // Fuse
            ctx.strokeStyle = '#8B4513'
            ctx.lineWidth = 2
            ctx.beginPath()
            ctx.moveTo(0, -10)
            ctx.quadraticCurveTo(5, -15, 3, -18)
            ctx.stroke()

            // Fuse spark (animated)
            const sparkSize = 3 + Math.sin(Date.now() / 50) * 2
            ctx.fillStyle = '#ffff00'
            ctx.shadowBlur = 15
            ctx.shadowColor = '#ff6600'
            ctx.beginPath()
            ctx.arc(3, -18, sparkSize, 0, Math.PI * 2)
            ctx.fill()

            ctx.shadowBlur = 0
            ctx.restore()
        })

        // Draw combo indicator
        if (this.comboMultiplier > 1) {
            ctx.fillStyle = '#ffcc00'
            ctx.font = 'bold 24px Arial'
            ctx.textAlign = 'center'
            ctx.fillText(`x${this.comboMultiplier} COMBO!`, w / 2, 100)
        }

        ctx.shadowBlur = 0
    },

    drawSpaceship(ctx, x, y) {
        // Determine color based on kills
        let mainColor, glowColor, accentColor, flameColor
        if (this.totalKills >= 4) {
            // Golden/powered up color after 4 kills
            mainColor = '#ffd700'
            glowColor = '#ffaa00'
            accentColor = '#fff4b0'
            flameColor = '#ff00ff'
        } else {
            // Default cyan color
            mainColor = '#00ccff'
            glowColor = '#0066aa'
            accentColor = '#66ddff'
            flameColor = '#ff6600'
        }

        // Engine flame animation
        const flameSize = 15 + Math.sin(this.player.engineFlame * Math.PI * 2) * 8

        // Main engine flame
        ctx.fillStyle = flameColor
        ctx.shadowBlur = 20
        ctx.shadowColor = flameColor
        ctx.beginPath()
        ctx.moveTo(x - 10, y + 25)
        ctx.lineTo(x, y + 25 + flameSize)
        ctx.lineTo(x + 10, y + 25)
        ctx.closePath()
        ctx.fill()

        // Inner flame (brighter)
        ctx.fillStyle = '#ffff00'
        ctx.beginPath()
        ctx.moveTo(x - 5, y + 25)
        ctx.lineTo(x, y + 25 + flameSize * 0.6)
        ctx.lineTo(x + 5, y + 25)
        ctx.closePath()
        ctx.fill()

        // Side thrusters
        ctx.fillStyle = flameColor
        ctx.shadowBlur = 10
        ctx.beginPath()
        ctx.moveTo(x - 22, y + 18)
        ctx.lineTo(x - 25, y + 18 + flameSize * 0.5)
        ctx.lineTo(x - 18, y + 18)
        ctx.closePath()
        ctx.fill()
        ctx.beginPath()
        ctx.moveTo(x + 18, y + 18)
        ctx.lineTo(x + 25, y + 18 + flameSize * 0.5)
        ctx.lineTo(x + 22, y + 18)
        ctx.closePath()
        ctx.fill()

        // Ship body (main hull)
        ctx.shadowBlur = 20
        ctx.shadowColor = glowColor
        ctx.fillStyle = mainColor
        ctx.beginPath()
        ctx.moveTo(x, y - 35) // Nose tip
        ctx.lineTo(x - 12, y - 10) // Left side upper
        ctx.lineTo(x - 15, y + 15) // Left side lower
        ctx.lineTo(x - 8, y + 25) // Left engine
        ctx.lineTo(x + 8, y + 25) // Right engine
        ctx.lineTo(x + 15, y + 15) // Right side lower
        ctx.lineTo(x + 12, y - 10) // Right side upper
        ctx.closePath()
        ctx.fill()

        // Left wing
        ctx.beginPath()
        ctx.moveTo(x - 12, y)
        ctx.lineTo(x - 30, y + 20)
        ctx.lineTo(x - 28, y + 15)
        ctx.lineTo(x - 15, y + 10)
        ctx.closePath()
        ctx.fill()

        // Right wing
        ctx.beginPath()
        ctx.moveTo(x + 12, y)
        ctx.lineTo(x + 30, y + 20)
        ctx.lineTo(x + 28, y + 15)
        ctx.lineTo(x + 15, y + 10)
        ctx.closePath()
        ctx.fill()

        // Wing tips (weapons)
        ctx.fillStyle = '#888888'
        ctx.shadowBlur = 5
        ctx.shadowColor = '#666666'
        ctx.fillRect(x - 32, y + 12, 6, 10)
        ctx.fillRect(x + 26, y + 12, 6, 10)

        // Cockpit window
        ctx.fillStyle = accentColor
        ctx.shadowBlur = 10
        ctx.shadowColor = accentColor
        ctx.beginPath()
        ctx.ellipse(x, y - 15, 6, 12, 0, 0, Math.PI * 2)
        ctx.fill()

        // Cockpit frame
        ctx.strokeStyle = mainColor
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.ellipse(x, y - 15, 8, 14, 0, 0, Math.PI * 2)
        ctx.stroke()

        // Detail lines on hull
        ctx.strokeStyle = accentColor
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(x - 8, y - 25)
        ctx.lineTo(x - 10, y + 10)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(x + 8, y - 25)
        ctx.lineTo(x + 10, y + 10)
        ctx.stroke()

        // Power indicator (shows after 4 kills)
        if (this.totalKills >= 4) {
            ctx.fillStyle = '#ffd700'
            ctx.shadowBlur = 25
            ctx.shadowColor = '#ffd700'
            ctx.font = 'bold 12px Arial'
            ctx.textAlign = 'center'
            ctx.fillText('★ POWERED ★', x, y - 50)
        }

        ctx.shadowBlur = 0
    },

    drawEnemy(ctx, e) {
        ctx.fillStyle = e.color
        ctx.shadowBlur = 15
        ctx.shadowColor = e.color

        if (e.type === 'normal') {
            // GRIM REAPER - Scary hooded death figure
            const size = 18

            // Dark flowing cloak/hood
            ctx.fillStyle = '#110011'
            ctx.shadowBlur = 20
            ctx.shadowColor = '#330033'
            ctx.beginPath()
            ctx.moveTo(e.x, e.y - size * 1.5)
            ctx.lineTo(e.x - size * 1.2, e.y + size * 0.8)
            ctx.quadraticCurveTo(e.x - size * 0.8, e.y + size * 1.2, e.x, e.y + size)
            ctx.quadraticCurveTo(e.x + size * 0.8, e.y + size * 1.2, e.x + size * 1.2, e.y + size * 0.8)
            ctx.closePath()
            ctx.fill()

            // Hood opening (dark void)
            ctx.fillStyle = '#000000'
            ctx.beginPath()
            ctx.ellipse(e.x, e.y - size * 0.3, size * 0.7, size * 0.9, 0, 0, Math.PI * 2)
            ctx.fill()

            // Glowing skull face inside hood
            ctx.fillStyle = e.color
            ctx.shadowColor = e.color
            ctx.shadowBlur = 15
            ctx.beginPath()
            ctx.ellipse(e.x, e.y - size * 0.2, size * 0.5, size * 0.6, 0, 0, Math.PI * 2)
            ctx.fill()

            // Empty eye sockets with hellfire glow
            ctx.fillStyle = '#ff0000'
            ctx.shadowColor = '#ff0000'
            ctx.shadowBlur = 20
            ctx.beginPath()
            ctx.arc(e.x - size * 0.2, e.y - size * 0.4, size * 0.15, 0, Math.PI * 2)
            ctx.fill()
            ctx.beginPath()
            ctx.arc(e.x + size * 0.2, e.y - size * 0.4, size * 0.15, 0, Math.PI * 2)
            ctx.fill()

            // Scythe weapon
            ctx.strokeStyle = '#888888'
            ctx.lineWidth = 3
            ctx.shadowBlur = 5
            ctx.shadowColor = '#666666'
            ctx.beginPath()
            ctx.moveTo(e.x + size * 1.5, e.y - size * 1.2)
            ctx.lineTo(e.x + size * 0.3, e.y + size * 0.8)
            ctx.stroke()

            // Scythe blade
            ctx.fillStyle = '#cccccc'
            ctx.shadowBlur = 10
            ctx.shadowColor = '#aaaaaa'
            ctx.beginPath()
            ctx.moveTo(e.x + size * 1.5, e.y - size * 1.2)
            ctx.quadraticCurveTo(e.x + size * 2, e.y - size * 0.5, e.x + size * 1.2, e.y - size * 0.3)
            ctx.lineTo(e.x + size * 1.5, e.y - size * 1.2)
            ctx.fill()

        } else if (e.type === 'fast') {
            // SHADOW WRAITH - Demonic fast attacker
            const size = 12

            // Jagged shadowy body
            ctx.fillStyle = '#220022'
            ctx.shadowBlur = 15
            ctx.shadowColor = e.color
            ctx.beginPath()
            ctx.moveTo(e.x, e.y - size)
            ctx.lineTo(e.x - size * 0.8, e.y - size * 0.3)
            ctx.lineTo(e.x - size * 1.5, e.y)
            ctx.lineTo(e.x - size * 0.6, e.y + size * 0.3)
            ctx.lineTo(e.x - size * 0.8, e.y + size)
            ctx.lineTo(e.x, e.y + size * 0.5)
            ctx.lineTo(e.x + size * 0.8, e.y + size)
            ctx.lineTo(e.x + size * 0.6, e.y + size * 0.3)
            ctx.lineTo(e.x + size * 1.5, e.y)
            ctx.lineTo(e.x + size * 0.8, e.y - size * 0.3)
            ctx.closePath()
            ctx.fill()

            // Inner demonic face
            ctx.fillStyle = e.color
            ctx.beginPath()
            ctx.arc(e.x, e.y, size * 0.5, 0, Math.PI * 2)
            ctx.fill()

            // Three evil eyes
            ctx.fillStyle = '#00ff00'
            ctx.shadowColor = '#00ff00'
            ctx.shadowBlur = 12
            ctx.beginPath()
            ctx.arc(e.x - size * 0.25, e.y - size * 0.1, size * 0.12, 0, Math.PI * 2)
            ctx.fill()
            ctx.beginPath()
            ctx.arc(e.x + size * 0.25, e.y - size * 0.1, size * 0.12, 0, Math.PI * 2)
            ctx.fill()
            ctx.beginPath()
            ctx.arc(e.x, e.y - size * 0.35, size * 0.1, 0, Math.PI * 2)
            ctx.fill()

            // Sharp claws
            ctx.fillStyle = '#ff3333'
            ctx.shadowBlur = 5
            for (let side = -1; side <= 1; side += 2) {
                for (let i = 0; i < 3; i++) {
                    ctx.beginPath()
                    ctx.moveTo(e.x + side * size * 1.5, e.y - size * 0.2 + i * size * 0.25)
                    ctx.lineTo(e.x + side * size * 2, e.y - size * 0.1 + i * size * 0.25)
                    ctx.lineTo(e.x + side * size * 1.5, e.y + i * size * 0.25)
                    ctx.closePath()
                    ctx.fill()
                }
            }

        } else if (e.type === 'big') {
            // NIGHTMARE BEAST - Massive eldritch horror
            const size = 30

            // Writhing tentacle-like body
            ctx.fillStyle = e.color
            ctx.shadowBlur = 30
            ctx.shadowColor = e.color
            ctx.beginPath()
            ctx.arc(e.x, e.y, size, 0, Math.PI * 2)
            ctx.fill()

            // Multiple horrifying eyes (7 eyes)
            ctx.fillStyle = '#ffff00'
            ctx.shadowColor = '#ff0000'
            ctx.shadowBlur = 15
            const eyePositions = [
                { x: 0, y: -0.4, s: 0.2 },
                { x: -0.35, y: -0.2, s: 0.15 },
                { x: 0.35, y: -0.2, s: 0.15 },
                { x: -0.5, y: 0.1, s: 0.12 },
                { x: 0.5, y: 0.1, s: 0.12 },
                { x: -0.2, y: 0.2, s: 0.1 },
                { x: 0.2, y: 0.2, s: 0.1 }
            ]
            eyePositions.forEach(eye => {
                ctx.beginPath()
                ctx.arc(e.x + eye.x * size, e.y + eye.y * size, size * eye.s, 0, Math.PI * 2)
                ctx.fill()
                // Black pupil
                ctx.fillStyle = '#000000'
                ctx.beginPath()
                ctx.arc(e.x + eye.x * size, e.y + eye.y * size, size * eye.s * 0.4, 0, Math.PI * 2)
                ctx.fill()
                ctx.fillStyle = '#ffff00'
            })

            // Massive fanged mouth
            ctx.fillStyle = '#220000'
            ctx.shadowBlur = 0
            ctx.beginPath()
            ctx.ellipse(e.x, e.y + size * 0.55, size * 0.6, size * 0.35, 0, 0, Math.PI * 2)
            ctx.fill()

            // Dripping fangs
            ctx.fillStyle = '#ffffcc'
            for (let i = -4; i <= 4; i++) {
                const fangHeight = (i % 2 === 0) ? size * 0.4 : size * 0.25
                ctx.beginPath()
                ctx.moveTo(e.x + i * size * 0.12 - size * 0.04, e.y + size * 0.45)
                ctx.lineTo(e.x + i * size * 0.12, e.y + size * 0.45 + fangHeight)
                ctx.lineTo(e.x + i * size * 0.12 + size * 0.04, e.y + size * 0.45)
                ctx.closePath()
                ctx.fill()
            }

            // Slimy drool drops
            ctx.fillStyle = '#66ff66'
            ctx.shadowColor = '#00ff00'
            ctx.shadowBlur = 8
            ctx.beginPath()
            ctx.ellipse(e.x - size * 0.2, e.y + size * 1.1, size * 0.08, size * 0.15, 0, 0, Math.PI * 2)
            ctx.fill()
            ctx.beginPath()
            ctx.ellipse(e.x + size * 0.3, e.y + size * 1.05, size * 0.06, size * 0.12, 0, 0, Math.PI * 2)
            ctx.fill()
        }

        ctx.shadowBlur = 0
    },

    spawnEnemy() {
        const difficulty = this.getDifficulty()
        const types = ['normal', 'normal', 'fast', 'big']
        const type = types[Math.floor(Math.random() * types.length)]

        let width, height, speed, color, points

        // Base speed adjusted by difficulty
        const diffSpeed = this.baseEnemySpeed * difficulty.speedMultiplier

        if (type === 'normal') {
            width = 36
            height = 38
            speed = diffSpeed * (1 + this.data.level * 0.05)
            color = '#ff3333'
            points = 10
        } else if (type === 'fast') {
            width = 24
            height = 27
            speed = diffSpeed * 1.8 * (1 + this.data.level * 0.05)
            color = '#ff9900'
            points = 20
        } else if (type === 'big') {
            width = 50
            height = 55
            speed = diffSpeed * 0.7 * (1 + this.data.level * 0.05)
            color = '#cc00ff'
            points = 30
        }

        const x = Math.random() * (this.screenWidth - width) + width / 2

        this.enemies.push({
            x: x,
            y: -30,
            width: width,
            height: height,
            speed: speed,
            type: type,
            color: color,
            points: points,
            wobbleOffset: Math.random() * Math.PI * 2
        })

        // Spawn interval based on difficulty
        this.enemySpawnInterval = difficulty.spawnInterval
    },

    spawnEnemyBomb(x, y) {
        this.enemyBombs.push({
            x: x,
            y: y,
            width: 20,
            height: 20,
            speed: 3 + this.data.level * 0.3, // Faster at higher levels
            rotation: 0
        })
    },

    spawnPowerUp() {
        const types = [
            { type: 'multishot', color: '#00ff00', icon: 'M' },
            { type: 'shield', color: '#00ffff', icon: 'S' },
            { type: 'speed', color: '#ffff00', icon: '⚡' }
        ]
        const powerUp = types[Math.floor(Math.random() * types.length)]

        this.powerUps.push({
            x: Math.random() * (this.screenWidth - 60) + 30,
            y: -30,
            width: 30,
            height: 30,
            ...powerUp
        })
    },

    activatePowerUp(type) {
        const now = Date.now()
        if (type === 'multishot') {
            this.multiShot = true
            this.multiShotEndTime = now + 5000
        } else if (type === 'shield') {
            this.shieldActive = true
            this.shieldEndTime = now + 4000
        } else if (type === 'speed') {
            this.shootInterval = 80
            setTimeout(() => {
                this.shootInterval = 150
            }, 5000)
        }
    },

    spawnExplosion(x, y, color) {
        const particleCount = 12
        for (let i = 0; i < particleCount; i++) {
            const angle = (Math.PI * 2 / particleCount) * i
            const speed = 50 + Math.random() * 100
            this.particles.push({
                x: x,
                y: y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                size: 3 + Math.random() * 4,
                color: color,
                life: 0.5 + Math.random() * 0.3,
                maxLife: 0.8
            })
        }
    },

    onEnemyKilled(enemy) {
        const now = Date.now()

        // Track total kills for color change
        this.totalKills++

        // Combo system
        if (now - this.lastKillTime < 1500) {
            this.killStreak++
            this.comboMultiplier = Math.min(5, 1 + Math.floor(this.killStreak / 3))
        } else {
            this.killStreak = 1
            this.comboMultiplier = 1
        }
        this.lastKillTime = now

        // Calculate score
        const points = enemy.points * this.comboMultiplier
        const newScore = this.data.score + points

        // Level up every 300 points (gradual progression)
        const newLevel = Math.floor(newScore / 300) + 1

        // Check if level changed - trigger level-up animation
        // Only level up if minimum time has passed since last level-up
        const timeSinceLastLevelUp = now - this.lastLevelUpTime
        if (newLevel > this.currentLevel && timeSinceLastLevelUp >= this.minLevelUpInterval) {
            this.currentLevel = newLevel
            this.isLevelingUp = true
            this.levelUpStartTime = Date.now()
            this.lastLevelUpTime = Date.now()
        }

        this.setData({
            score: newScore,
            level: newLevel
        })

        // Update high score
        if (newScore > this.data.highScore) {
            this.setData({ highScore: newScore })
            wx.setStorageSync('highScore', newScore)
        }
    },

    checkCollision(rect1, rect2) {
        return (
            rect1.x - rect1.width / 2 < rect2.x + rect2.width / 2 &&
            rect1.x + rect1.width / 2 > rect2.x - rect2.width / 2 &&
            rect1.y - rect1.height / 2 < rect2.y + rect2.height / 2 &&
            rect1.y + rect1.height / 2 > rect2.y - rect2.height / 2
        )
    },

    triggerGameOver() {
        this.isTouching = false
        this.setData({ gameOver: true })
        // Game over screen is rendered by main game loop
    },

    renderGameOverScreen() {
        if (!this.data.gameOver) return
        if (!this.ctx) return

        const ctx = this.ctx
        const w = this.screenWidth
        const h = this.screenHeight

        // Semi-transparent overlay
        ctx.fillStyle = 'rgba(0, 0, 0, 0.7)'
        ctx.fillRect(0, 0, w, h)

        // Game Over Title
        ctx.shadowBlur = 30
        ctx.shadowColor = '#ff4444'
        ctx.fillStyle = '#ff4444'
        ctx.font = 'bold 48px Arial'
        ctx.textAlign = 'center'
        ctx.fillText('GAME OVER', w / 2, h / 2 - 80)
        ctx.shadowBlur = 0

        // Final Score
        ctx.fillStyle = '#00ffcc'
        ctx.font = 'bold 32px Arial'
        ctx.fillText('Score: ' + this.data.score, w / 2, h / 2 - 20)

        // Level
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)'
        ctx.font = '20px Arial'
        ctx.fillText('Level Reached: ' + this.data.level, w / 2, h / 2 + 20)

        // New High Score message
        if (this.data.score >= this.data.highScore && this.data.score > 0) {
            ctx.fillStyle = '#ffcc00'
            ctx.font = 'bold 24px Arial'
            ctx.fillText('NEW HIGH SCORE!', w / 2, h / 2 + 60)
        }

        // Restart Button
        const btnY = h / 2 + 120
        const btnWidth = 180
        const btnHeight = 50

        ctx.shadowBlur = 20
        ctx.shadowColor = '#00cc66'
        ctx.fillStyle = '#00cc66'
        ctx.fillRect(w / 2 - btnWidth / 2, btnY - btnHeight / 2, btnWidth, btnHeight)
        ctx.shadowBlur = 0

        ctx.fillStyle = '#ffffff'
        ctx.font = 'bold 22px Arial'
        ctx.fillText('PLAY AGAIN', w / 2, btnY + 8)

        // Store button bounds
        this.restartButtonBounds = {
            x: w / 2 - btnWidth / 2,
            y: btnY - btnHeight / 2,
            width: btnWidth,
            height: btnHeight
        }
    },

    // Input
    onTouchStart(e) {
        const touch = e.touches[0]

        // Check if on start screen and button was clicked
        if (!this.data.gameStarted && !this.data.gameOver && this.startButtonBounds) {
            const btn = this.startButtonBounds
            if (touch.x >= btn.x && touch.x <= btn.x + btn.width &&
                touch.y >= btn.y && touch.y <= btn.y + btn.height) {
                this.beginGame()
                return
            }
        }

        // Check if on game over screen and restart button was clicked
        if (this.data.gameOver && this.restartButtonBounds) {
            const btn = this.restartButtonBounds
            if (touch.x >= btn.x && touch.x <= btn.x + btn.width &&
                touch.y >= btn.y && touch.y <= btn.y + btn.height) {
                this.restartGame()
                return
            }
        }

        if (this.data.gameOver) return
        if (!this.data.gameStarted) return

        this.isTouching = true
        this.player.x = touch.x
        this.player.x = Math.max(this.player.width / 2, Math.min(this.screenWidth - this.player.width / 2, this.player.x))
    },

    onTouchMove(e) {
        if (this.data.gameOver || !this.isPlaying) return
        const touch = e.touches[0]
        this.player.x = touch.x
        this.player.x = Math.max(this.player.width / 2, Math.min(this.screenWidth - this.player.width / 2, this.player.x))
    },

    onTouchEnd() {
        this.isTouching = false
    },

    shoot() {
        if (this.multiShot) {
            // Triple shot
            this.bullets.push(
                { x: this.player.x - 15, y: this.player.y - 30, width: 4, height: 16, speed: 12 },
                { x: this.player.x, y: this.player.y - 35, width: 4, height: 16, speed: 14 },
                { x: this.player.x + 15, y: this.player.y - 30, width: 4, height: 16, speed: 12 }
            )
        } else {
            this.bullets.push({
                x: this.player.x,
                y: this.player.y - 30,
                width: 4,
                height: 16,
                speed: 12
            })
        }
    }
})
