// The PDF button, inside a claude.ai artifact. The artifact's frame refuses <a download> and window.print, so the
// page asks for the `downloads` capability and hands it the PDF, which is stored as one of the artifact's assets.
// Markup:  <a class="pdfx" href="/_blob/ASSET_ID" target="_blank" rel="noopener" data-filename="Book.pdf">PDF</a>
// Where the capability is missing (a viewer it is not offered to), the click is left alone and the link opens the
// PDF if it can. Where there is no artifact runtime at all (a copy of the page opened from disk), the button hides.
// From the exporter in "PDF exporter for a web book".
{
  const links = [...document.querySelectorAll('a.pdfx')];
  let downloads = null, tries = 0;
  const look = () => {
    if (window.claude && typeof window.claude.use === 'function')
      window.claude.use('downloads').then((d) => { downloads = d; }, () => {});
    else if (++tries < 12) setTimeout(look, 250);            // the runtime may arrive a moment after this script runs
    else links.forEach((a) => { a.hidden = true; });
  };
  if (links.length) look();

  for (const a of links) a.addEventListener('click', async (e) => {
    if (!downloads) return;
    e.preventDefault();
    if (a.dataset.busy) return;
    const label = a.textContent;
    a.dataset.busy = '1';
    a.textContent = 'Preparing…';
    try {
      const res = await fetch(a.href);
      if (!res.ok) throw { code: 'fetch' };
      await downloads.save({ filename: a.dataset.filename || 'book.pdf', data: await res.blob() });
      a.textContent = 'Saved';
    } catch (err) {
      const code = err && err.code;
      a.textContent = code === 'declined' ? 'Not saved'
        : code === 'host_unavailable' ? 'Open in a browser to save'
        : code === 'rate_limited' ? 'Try again shortly' : 'Could not save';
      if (['unavailable', 'not_granted', 'capability_disabled', 'capability_removed', 'host_unavailable'].includes(code)) downloads = null;
    }
    setTimeout(() => { a.textContent = label; delete a.dataset.busy; }, 2600);
  });
}
