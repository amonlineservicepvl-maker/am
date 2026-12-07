import {
  animate,
  motion,
  useInView,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import type { PointerEvent, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';

interface AnimatedCounterProps {
  value: number;
  duration?: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  formatIndian?: boolean;
  className?: string;
}

export function AnimatedCounter({
  value,
  duration = 1.05,
  prefix = '',
  suffix = '',
  decimals = 0,
  formatIndian = true,
  className = '',
}: AnimatedCounterProps) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, amount: 0.25 });
  const prefersReducedMotion = useReducedMotion();
  const [displayValue, setDisplayValue] = useState(value);

  useEffect(() => {
    if (!inView) return;
    if (prefersReducedMotion) {
      setDisplayValue(value);
      return;
    }

    const controls = animate(0, value, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        setDisplayValue(latest);
      },
      onComplete: () => {
        setDisplayValue(value);
      },
    });

    return () => controls.stop();
  }, [inView, value, duration, prefersReducedMotion]);

  const formatted = (() => {
    const num = decimals > 0 ? Number(displayValue.toFixed(decimals)) : Math.round(displayValue);
    if (!formatIndian) {
      return decimals > 0 ? num.toFixed(decimals) : String(num);
    }
    return num.toLocaleString('en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  })();

  return (
    <span ref={ref} className={`tabular-nums ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

interface TiltCardProps {
  children: ReactNode;
  className?: string;
  maxTilt?: number;
  sheenColor?: string;
  staggerIndex?: number;
}

export function TiltCard({
  children,
  className = '',
  maxTilt = 6.5,
  sheenColor = 'rgba(255, 255, 255, 0.45)',
  staggerIndex = 0,
}: TiltCardProps) {
  const prefersReducedMotion = useReducedMotion();
  const cardRef = useRef<HTMLDivElement | null>(null);

  const mouseX = useMotionValue(0.5);
  const mouseY = useMotionValue(0.5);
  const [hovered, setHovered] = useState(false);

  const smoothX = useSpring(mouseX, { stiffness: 260, damping: 24, mass: 0.5 });
  const smoothY = useSpring(mouseY, { stiffness: 260, damping: 24, mass: 0.5 });

  const rotateX = useTransform(smoothY, [0, 1], [maxTilt, -maxTilt]);
  const rotateY = useTransform(smoothX, [0, 1], [-maxTilt, maxTilt]);
  const sheenX = useTransform(smoothX, [0, 1], ['0%', '100%']);
  const sheenY = useTransform(smoothY, [0, 1], ['0%', '100%']);

  const sheenBackground = useMotionTemplate`radial-gradient(280px circle at ${sheenX} ${sheenY}, ${sheenColor}, transparent 72%)`;

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion || e.pointerType === 'touch' || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    mouseX.set(px);
    mouseY.set(py);
  };

  const handlePointerEnter = (e: PointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion || e.pointerType === 'touch') return;
    setHovered(true);
  };

  const handlePointerLeave = () => {
    setHovered(false);
    mouseX.set(0.5);
    mouseY.set(0.5);
  };

  return (
    <motion.div
      ref={cardRef}
      initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
      whileInView={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{
        duration: 0.42,
        delay: Math.min((staggerIndex % 6) * 0.045, 0.22),
        ease: [0.22, 1, 0.36, 1],
      }}
      style={
        prefersReducedMotion
          ? undefined
          : {
              rotateX,
              rotateY,
              transformPerspective: 960,
              transformStyle: 'preserve-3d',
            }
      }
      whileHover={prefersReducedMotion ? undefined : { y: -6, scale: 1.012 }}
      onPointerMove={handlePointerMove}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      className={`relative will-change-transform ${className}`}
    >
      {!prefersReducedMotion && (
        <motion.div
          aria-hidden="true"
          style={{ background: sheenBackground }}
          animate={{ opacity: hovered ? 1 : 0 }}
          transition={{ duration: 0.2 }}
          className="pointer-events-none absolute inset-0 z-10 rounded-[inherit]"
        />
      )}
      {children}
    </motion.div>
  );
}
