/* Runs before first paint so the page never flashes the wrong theme. */
window.MC_applyTheme = () => { let t = null; try { t = localStorage.getItem('medicalcad.theme'); } catch (e) { /* storage blocked */ } document.documentElement.dataset.theme = t || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); };
window.MC_applyTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', window.MC_applyTheme);
