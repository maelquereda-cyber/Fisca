/**
 * Arbitrage Fiscal 2026 — Navigation mobile partagée
 */
(function () {
  'use strict';

  function initNav() {
    const toggleBtn = document.getElementById('btn-mobile-nav');
    const navMenu = document.getElementById('site-nav');
    if (!toggleBtn || !navMenu) return;

    toggleBtn.addEventListener('click', function () {
      const isOpen = navMenu.classList.toggle('is-open');
      toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });

    document.addEventListener('click', function (e) {
      if (!navMenu.classList.contains('is-open')) return;
      if (!e.target.closest('.site-header')) {
        navMenu.classList.remove('is-open');
        toggleBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNav);
  } else {
    initNav();
  }
})();
