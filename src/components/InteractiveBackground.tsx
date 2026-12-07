import { useEffect, useRef } from 'react';

interface InteractiveBackgroundProps {
  variant?: 'hero' | 'page';
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  alpha: number;
  pulseOffset: number;
}

interface Ripple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
}

const BRAND_SPECTRUM = [
  '124, 58, 237', // violet
  '37, 99, 235', // royal blue
  '6, 182, 212', // cyan
  '236, 72, 153', // magenta pink
  '245, 158, 11', // warm amber gold (matches AM logo)
];

export function InteractiveBackground({ variant = 'hero' }: InteractiveBackgroundProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const spotlightRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (variant !== 'hero') return;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId = 0;
    let width = 0;
    let height = 0;
    let particles: Particle[] = [];
    const ripples: Ripple[] = [];
    const pointer = { x: -9999, y: -9999, active: false };
    let colorCycle = 0;

    const buildParticles = (w: number, h: number) => {
      const area = w * h;
      const count = Math.max(28, Math.min(64, Math.floor(area / 22000)));
      const next: Particle[] = [];
      for (let i = 0; i < count; i += 1) {
        const speed = 0.22 + Math.random() * 0.36;
        const angle = Math.random() * Math.PI * 2;
        next.push({
          x: Math.random() * w,
          y: Math.random() * h,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          radius: 1.8 + Math.random() * 2.4,
          color: BRAND_SPECTRUM[i % BRAND_SPECTRUM.length],
          alpha: 0.35 + Math.random() * 0.45,
          pulseOffset: Math.random() * Math.PI * 2,
        });
      }
      particles = next;
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildParticles(width, height);
    };

    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const inside =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;

      if (!inside) {
        pointer.active = false;
        if (spotlightRef.current) {
          spotlightRef.current.style.opacity = '0';
        }
        return;
      }

      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.active = true;

      if (spotlightRef.current) {
        spotlightRef.current.style.opacity = '1';
        spotlightRef.current.style.transform = `translate3d(${pointer.x - 210}px, ${pointer.y - 210}px, 0)`;
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) {
        return;
      }
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      ripples.push({
        x,
        y,
        radius: 8,
        maxRadius: 170,
        alpha: 0.42,
        color: BRAND_SPECTRUM[colorCycle % BRAND_SPECTRUM.length],
      });
      colorCycle += 1;
      if (ripples.length > 6) {
        ripples.shift();
      }
    };

    const handlePointerLeave = () => {
      pointer.active = false;
      if (spotlightRef.current) {
        spotlightRef.current.style.opacity = '0';
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('blur', handlePointerLeave);

    let tick = 0;

    const render = () => {
      if (document.hidden) {
        animationFrameId = window.requestAnimationFrame(render);
        return;
      }

      tick += 0.018;
      ctx.clearRect(0, 0, width, height);

      // Update & draw particles
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;

        // Soft wrap around edges
        if (p.x < -12) p.x = width + 12;
        if (p.x > width + 12) p.x = -12;
        if (p.y < -12) p.y = height + 12;
        if (p.y > height + 12) p.y = -12;

        // Subtle pointer attraction within range
        if (pointer.active) {
          const dx = pointer.x - p.x;
          const dy = pointer.y - p.y;
          const distSq = dx * dx + dy * dy;
          if (distSq > 400 && distSq < 32400) {
            const dist = Math.sqrt(distSq);
            p.x += (dx / dist) * 0.28;
            p.y += (dy / dist) * 0.28;
          }
        }
      }

      // Draw constellation links between nearby particles
      const maxLinkDist = 132;
      const maxLinkDistSq = maxLinkDist * maxLinkDist;
      ctx.lineWidth = 1;

      for (let i = 0; i < particles.length; i += 1) {
        const a = particles[i];
        for (let j = i + 1; j < particles.length; j += 1) {
          const b = particles[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < maxLinkDistSq) {
            const ratio = 1 - Math.sqrt(distSq) / maxLinkDist;
            ctx.strokeStyle = `rgba(${a.color}, ${(ratio * 0.22).toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }

        // Pointer tether lines
        if (pointer.active) {
          const dx = pointer.x - a.x;
          const dy = pointer.y - a.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < 28900) {
            const ratio = 1 - Math.sqrt(distSq) / 170;
            ctx.strokeStyle = `rgba(${a.color}, ${(ratio * 0.38).toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(pointer.x, pointer.y);
            ctx.stroke();
          }
        }
      }

      // Draw glowing particle nodes
      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        const twinkle = 0.72 + Math.sin(tick * 1.9 + p.pulseOffset) * 0.28;
        const r = p.radius * twinkle;

        // Soft outer halo
        ctx.fillStyle = `rgba(${p.color}, ${(p.alpha * 0.22 * twinkle).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 3.1, 0, Math.PI * 2);
        ctx.fill();

        // Crisp core
        ctx.fillStyle = `rgba(${p.color}, ${(p.alpha * twinkle).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw expanding click ripple waves
      for (let i = ripples.length - 1; i >= 0; i -= 1) {
        const rp = ripples[i];
        rp.radius += 2.6;
        rp.alpha *= 0.962;

        if (rp.radius >= rp.maxRadius || rp.alpha <= 0.015) {
          ripples.splice(i, 1);
          continue;
        }

        ctx.strokeStyle = `rgba(${rp.color}, ${rp.alpha.toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.radius, 0, Math.PI * 2);
        ctx.stroke();
      }

      animationFrameId = window.requestAnimationFrame(render);
    };

    animationFrameId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(animationFrameId);
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('blur', handlePointerLeave);
    };
  }, [variant]);

  if (variant === 'page') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden print:hidden"
      >
        <div className="animate-orb-slow absolute -top-32 left-[8%] h-[420px] w-[420px] rounded-full bg-gradient-to-br from-violet-400/14 via-blue-400/10 to-cyan-300/12 blur-3xl" />
        <div className="animate-orb-reverse absolute top-[38%] -right-24 h-[460px] w-[460px] rounded-full bg-gradient-to-tr from-pink-400/12 via-purple-400/10 to-cyan-300/12 blur-3xl" />
        <div className="animate-aurora-ribbon absolute bottom-[-10%] left-[22%] h-[360px] w-[540px] rounded-full bg-gradient-to-r from-cyan-400/10 via-blue-400/10 to-amber-300/10 blur-3xl" />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden print:hidden"
    >
      {/* 1. Animated Multi-Stop Aurora Silk Ribbons */}
      <div className="animate-aurora-ribbon absolute -top-36 -left-28 h-[460px] w-[620px] rounded-full bg-gradient-to-br from-violet-500/26 via-blue-500/20 to-cyan-400/22 blur-3xl" />
      <div className="animate-orb-reverse absolute top-8 -right-28 h-[500px] w-[540px] rounded-full bg-gradient-to-bl from-pink-500/22 via-fuchsia-500/16 to-cyan-400/20 blur-3xl" />
      <div className="animate-float-gentle absolute -bottom-28 left-[28%] h-[380px] w-[520px] rounded-full bg-gradient-to-tr from-amber-400/16 via-pink-400/14 to-indigo-400/18 blur-3xl" />

      {/* 2. Interactive Cursor-Following Aurora Spotlight */}
      <div
        ref={spotlightRef}
        className="absolute top-0 left-0 h-[420px] w-[420px] rounded-full opacity-0 transition-opacity duration-300 will-change-transform"
        style={{
          background:
            'radial-gradient(circle, rgba(99, 102, 241, 0.22) 0%, rgba(6, 182, 212, 0.14) 36%, rgba(236, 72, 153, 0.08) 62%, transparent 74%)',
          filter: 'blur(26px)',
        }}
      />

      {/* 3. Architectural Precision Grid + Traveling Light Beams */}
      <div
        className="absolute inset-0 opacity-[0.38]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(99, 102, 241, 0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(99, 102, 241, 0.08) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
          maskImage:
            'radial-gradient(ellipse 85% 80% at 50% 42%, rgba(0,0,0,0.9) 35%, transparent 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 85% 80% at 50% 42%, rgba(0,0,0,0.9) 35%, transparent 100%)',
        }}
      />

      {/* Horizontal Gliding Spectrum Light Beams */}
      <div className="animate-beam-x absolute top-[18%] left-0 h-[2px] w-56 bg-gradient-to-r from-transparent via-cyan-400/70 to-transparent" />
      <div className="animate-beam-x-delayed absolute top-[62%] left-0 h-[2px] w-72 bg-gradient-to-r from-transparent via-pink-500/60 to-transparent" />
      {/* Vertical Gliding Spectrum Light Beams */}
      <div className="animate-beam-y absolute top-0 left-[22%] h-52 w-[2px] bg-gradient-to-b from-transparent via-violet-500/60 to-transparent" />
      <div className="animate-beam-y-delayed absolute top-0 right-[18%] h-60 w-[2px] bg-gradient-to-b from-transparent via-blue-500/55 to-transparent" />

      {/* 4. Precision Rotating Orbital Geometry Rings */}
      <svg
        className="animate-orbit-slow absolute -top-24 right-[6%] h-[420px] w-[420px] opacity-35"
        viewBox="0 0 420 420"
        fill="none"
      >
        <defs>
          <linearGradient id="am-orbit-grad-1" x1="0" y1="0" x2="420" y2="420">
            <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.55" />
            <stop offset="50%" stopColor="#06b6d4" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#ec4899" stopOpacity="0.55" />
          </linearGradient>
        </defs>
        <circle
          cx="210"
          cy="210"
          r="182"
          stroke="url(#am-orbit-grad-1)"
          strokeWidth="1.2"
          strokeDasharray="10 14"
        />
        <circle
          cx="210"
          cy="210"
          r="134"
          stroke="url(#am-orbit-grad-1)"
          strokeWidth="1"
          strokeDasharray="4 10"
          opacity="0.7"
        />
        <circle cx="210" cy="28" r="4" fill="#06b6d4" opacity="0.85" />
        <circle cx="392" cy="210" r="3.5" fill="#ec4899" opacity="0.85" />
      </svg>

      <svg
        className="animate-orbit-reverse absolute -bottom-28 -left-20 h-[360px] w-[360px] opacity-30"
        viewBox="0 0 360 360"
        fill="none"
      >
        <defs>
          <linearGradient id="am-orbit-grad-2" x1="0" y1="360" x2="360" y2="0">
            <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.55" />
            <stop offset="50%" stopColor="#2563eb" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#a855f7" stopOpacity="0.55" />
          </linearGradient>
        </defs>
        <circle
          cx="180"
          cy="180"
          r="150"
          stroke="url(#am-orbit-grad-2)"
          strokeWidth="1.2"
          strokeDasharray="12 16"
        />
        <circle cx="180" cy="30" r="4" fill="#f59e0b" opacity="0.85" />
      </svg>

      {/* 5. Floating Frosted Glass Architectural Prisms */}
      <div className="animate-prism-float absolute top-[14%] left-[4%] hidden h-14 w-14 rotate-12 rounded-2xl border border-white/75 bg-gradient-to-br from-violet-400/20 to-cyan-300/15 shadow-lg shadow-indigo-500/10 backdrop-blur-sm xl:block" />
      <div className="animate-prism-float-delayed absolute bottom-[16%] right-[3.5%] hidden h-16 w-16 -rotate-12 rounded-2xl border border-white/75 bg-gradient-to-tr from-pink-400/20 to-amber-300/15 shadow-lg shadow-pink-500/10 backdrop-blur-sm xl:block" />
      <div className="animate-float-gentle absolute top-[46%] left-[47%] hidden h-10 w-10 rotate-45 rounded-xl border border-indigo-200/70 bg-white/40 backdrop-blur-xs lg:block" />

      {/* 6. Interactive 2D Constellation Network & Click Ripple Canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
    </div>
  );
}
