/* Version lien (iPhone, Android, ordinateur) : hors connexion et aide pour l'écran d'accueil. */
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
(function () {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  let seen = false; try { seen = localStorage.getItem('bdn:ajout') === '1'; } catch (e) {}
  if (!ios || installed || seen) return;
  setTimeout(() => {
    const d = document.createElement('div'); d.className = 'ajout'; d.setAttribute('role', 'note');
    d.innerHTML = 'Pour avoir <b>Library Bodard</b> comme une application : touche <b>Partager</b> (le carré avec la flèche), puis <b>« Sur l’écran d’accueil »</b>.<button aria-label="Fermer">×</button>';
    d.querySelector('button').onclick = () => { d.remove(); try { localStorage.setItem('bdn:ajout', '1'); } catch (e) {} };
    document.body.appendChild(d);
  }, 2500);
})();
