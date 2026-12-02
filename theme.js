// Runs before first paint (blocking, tiny) so a saved light theme never flashes dark.
try { const t = localStorage.getItem('squish:theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch {}
