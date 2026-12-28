import { useEffect, useRef } from 'react';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import AOS from 'aos';

gsap.registerPlugin(ScrollTrigger);

let activeLenis: Lenis | null = null;
let aosInitialized = false;

const prefersReducedMotion = (): boolean => {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

/**
 * Scroll smoothly (or instantly on route change) to the top of the page.
 */
export function scrollPageToTop(immediate = true): void {
  if (typeof window === 'undefined') return;
  if (activeLenis) {
    activeLenis.scrollTo(0, { immediate });
  } else {
    window.scrollTo({ top: 0, behavior: immediate ? 'auto' : 'smooth' });
  }
}

/**
 * Mounts Lenis smooth scrolling globally, synced to GSAP ticker & ScrollTrigger.
 * Automatically disabled under prefers-reduced-motion and bypassed inside modals
 * or nested scrollable containers (tables, textareas, bottom sheets).
 */
export function useLenisSmoothScroll(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || prefersReducedMotion()) return;

    const lenis = new Lenis({
      duration: 1.1,
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      touchMultiplier: 1.15,
      autoRaf: false,
      prevent: (node: HTMLElement) => {
        if (!node || typeof node.closest !== 'function') return false;
        return Boolean(
          node.closest(
            '[data-lenis-prevent], .fixed.inset-0, .overflow-x-auto, .overflow-y-auto, .custom-scrollbar, textarea'
          )
        );
      },
    });

    activeLenis = lenis;
    lenis.on('scroll', ScrollTrigger.update);

    const onTick = (time: number) => {
      lenis.raf(time * 1000);
    };

    gsap.ticker.add(onTick);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(onTick);
      lenis.destroy();
      if (activeLenis === lenis) {
        activeLenis = null;
      }
    };
  }, []);
}

const isInsideExcludedContainer = (el: Element): boolean => {
  return Boolean(
    el.closest('.fixed.inset-0, nav, aside, header, [data-no-scroll-anim], .no-print')
  );
};

/**
 * Combines AOS fade-up (600ms) on every feature section with GSAP ScrollTrigger
 * staggered card reveals across all pages. Safely skips reduced-motion users
 * and prevents elements from staying stuck at opacity: 0 on SPA route switches.
 */
export function useScrollRevealEffects(routeKey: string): void {
  const prevRouteRef = useRef<string>(routeKey);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const reduced = prefersReducedMotion();

    if (!aosInitialized) {
      AOS.init({
        duration: 600,
        easing: 'ease-out-cubic',
        once: true,
        offset: 40,
        debounceDelay: 50,
        throttleDelay: 60,
        disable: () => prefersReducedMotion(),
      });
      aosInitialized = true;
    }

    if (prevRouteRef.current !== routeKey) {
      prevRouteRef.current = routeKey;
      scrollPageToTop(true);
    }

    if (reduced) {
      return;
    }

    const container = document.querySelector<HTMLElement>('.app-workspace');
    if (!container) return;

    const ctx = gsap.context(() => {}, container);
    let observerTimer: number | null = null;
    let initTimer: number | null = null;
    const processedCards = new WeakSet<Element>();

    const applyEffects = () => {
      const root = document.querySelector<HTMLElement>('.app-workspace');
      if (!root) return;

      // 1. AOS fade-up (duration 600ms) on every feature <section>
      const sections = Array.from(root.querySelectorAll('section'));
      let sectionIndex = 0;
      sections.forEach((sec) => {
        if (isInsideExcludedContainer(sec)) return;
        if (!sec.hasAttribute('data-aos')) {
          sec.setAttribute('data-aos', 'fade-up');
        }
        if (!sec.hasAttribute('data-aos-duration')) {
          sec.setAttribute('data-aos-duration', '600');
        }
        if (!sec.hasAttribute('data-aos-delay') && sectionIndex > 0) {
          sec.setAttribute('data-aos-delay', String(Math.min(sectionIndex * 50, 200)));
        }
        sectionIndex += 1;
      });

      AOS.refreshHard();

      // 2. GSAP ScrollTrigger staggered reveal on cards (skip <section> owned by AOS)
      const candidates = Array.from(
        root.querySelectorAll<HTMLElement>(
          '.neo-card-interactive, [data-gsap-card], .neo-card, .neo-card-dark, .liquid-glass'
        )
      ).filter((el) => {
        if (processedCards.has(el)) return false;
        if (isInsideExcludedContainer(el)) return false;
        if (el.tagName === 'SECTION' || el.hasAttribute('data-aos')) return false;
        // Skip nested card inside another card being animated
        const parentCard = el.parentElement?.closest('[data-gsap-card], .neo-card-interactive');
        if (parentCard && root.contains(parentCard)) return false;
        return true;
      });

      if (candidates.length === 0) return;

      candidates.forEach((el) => processedCards.add(el));

      ctx.add(() => {
        const viewportLimit = window.innerHeight * 0.98;
        const aboveFold: HTMLElement[] = [];
        const belowFold: HTMLElement[] = [];

        candidates.forEach((el) => {
          const rect = el.getBoundingClientRect();
          if (rect.top < viewportLimit) {
            aboveFold.push(el);
          } else {
            belowFold.push(el);
          }
        });

        if (aboveFold.length > 0) {
          gsap.fromTo(
            aboveFold,
            { opacity: 0, y: 20, scale: 0.985 },
            {
              opacity: 1,
              y: 0,
              scale: 1,
              duration: 0.5,
              ease: 'power3.out',
              stagger: 0.05,
              overwrite: 'auto',
              clearProps: 'transform,opacity',
            }
          );
        }

        if (belowFold.length > 0) {
          gsap.set(belowFold, { opacity: 0, y: 26, scale: 0.985 });
          ScrollTrigger.batch(belowFold, {
            start: 'top 93%',
            once: true,
            interval: 0.08,
            batchMax: 8,
            onEnter: (batch) => {
              gsap.to(batch, {
                opacity: 1,
                y: 0,
                scale: 1,
                duration: 0.55,
                ease: 'power3.out',
                stagger: 0.065,
                overwrite: 'auto',
                clearProps: 'transform,opacity',
              });
            },
          });
        }

        ScrollTrigger.refresh();
      });
    };

    // Wait briefly so the page shape-morph mount settles before measuring positions
    initTimer = window.setTimeout(applyEffects, 280);

    // Re-scan when sub-tabs or async data append new cards/sections
    const observer = new MutationObserver(() => {
      if (observerTimer !== null) window.clearTimeout(observerTimer);
      observerTimer = window.setTimeout(applyEffects, 220);
    });
    observer.observe(container, { childList: true, subtree: true });

    // Safety net: ensure AOS elements visible in viewport never stay hidden
    const safetyTimer = window.setTimeout(() => {
      AOS.refreshHard();
      ScrollTrigger.refresh();
    }, 900);

    return () => {
      if (initTimer !== null) window.clearTimeout(initTimer);
      if (observerTimer !== null) window.clearTimeout(observerTimer);
      window.clearTimeout(safetyTimer);
      observer.disconnect();
      ctx.revert();
    };
  }, [routeKey]);
}
