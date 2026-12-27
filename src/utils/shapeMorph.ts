import type { Transition } from 'motion/react';

export const SHAPE_MORPH_SPRING: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 34,
  mass: 0.72,
};

export const SHAPE_MORPH_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const PAGE_SHAPE_MORPH_VARIANTS = {
  initial: {
    opacity: 0.2,
    scale: 0.985,
    y: 8,
    clipPath: 'inset(1.5% 1.2% 0% 1.2% round 28px)',
  },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    clipPath: 'inset(0% 0% 0% 0% round 0px)',
  },
  exit: {
    opacity: 0,
    scale: 0.985,
    y: -6,
    clipPath: 'inset(0% 1.2% 2% 1.2% round 26px)',
  },
};

export const CARD_SHAPE_MORPH_VARIANTS = {
  initial: {
    opacity: 0,
    scale: 0.97,
    clipPath: 'inset(3% 2% 3% 2% round 28px)',
  },
  animate: {
    opacity: 1,
    scale: 1,
    clipPath: 'inset(0% 0% 0% 0% round 16px)',
  },
  exit: {
    opacity: 0,
    scale: 0.97,
    clipPath: 'inset(2% 3% 2% 3% round 28px)',
  },
};

export const MENU_POP_MORPH_VARIANTS = {
  initial: {
    opacity: 0,
    scale: 0.88,
    clipPath: 'inset(0% 0% 90% 70% round 26px)',
  },
  animate: {
    opacity: 1,
    scale: 1,
    clipPath: 'inset(0% 0% 0% 0% round 16px)',
  },
  exit: {
    opacity: 0,
    scale: 0.9,
    clipPath: 'inset(0% 0% 85% 65% round 26px)',
  },
};
