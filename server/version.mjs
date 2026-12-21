/** Nur eine Git-Kennung in die HTML-Vorlage übernehmen, nie beliebige Umgebungswerte. */
export function withSourceCommit(html, commit) {
  if (typeof commit !== 'string' || !/^[a-f0-9]{7,64}$/i.test(commit)) return html;
  return Buffer.from(html.toString('utf8').replace('data-commit=""', `data-commit="${commit.slice(0, 8)}"`));
}
