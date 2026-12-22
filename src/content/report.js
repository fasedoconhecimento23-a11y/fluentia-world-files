/**
 * Geração de relatório HTML offline para o validador de conteúdos.
 */

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateReport(validationResult, comparisonResult = null) {
  const { errors = [], warnings = [] } = validationResult ?? {};
  const allFindings = [...errors, ...warnings];
  const blocks = allFindings.filter((f) => f.severity === 'bloqueio');
  const warns = allFindings.filter((f) => f.severity === 'aviso');

  const rows = allFindings.map((f, i) => {
    const severity = f.severity === 'bloqueio' ? 'Bloqueio' : 'Aviso';
    const cls = f.severity === 'bloqueio' ? 'block' : 'warn';
    return `<tr class="${cls}" data-severity="${cls}" data-code="${escapeHtml(f.code)}">
      <td>${i + 1}</td>
      <td>${escapeHtml(severity)}</td>
      <td>${escapeHtml(f.code)}</td>
      <td>${escapeHtml(f.path)}</td>
      <td>${escapeHtml(f.message)}</td>
    </tr>`;
  }).join('\n');

  const comparisonSection = comparisonResult ? `
  <section id="comparison">
    <h2>Comparação</h2>
    <p>Acrescentados: ${comparisonResult.summary.added} | Alterados: ${comparisonResult.summary.changed} | Retirados: ${comparisonResult.summary.removed} | Bloqueios: ${comparisonResult.summary.blocks}</p>
    <ul>
      ${comparisonResult.added.map((a) => `<li>Acrescentado: ${escapeHtml(a.id)}</li>`).join('')}
      ${comparisonResult.changed.map((c) => `<li>Alterado: ${escapeHtml(c.id)}</li>`).join('')}
      ${comparisonResult.removed.map((r) => `<li>Retirado: ${escapeHtml(r.id)}</li>`).join('')}
    </ul>
  </section>` : '';

  return `<!DOCTYPE html>
<html lang="pt">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Relatório de Conteúdos — Fluentia World</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 2rem; color: #1a1a1a; }
    h1 { color: #2c3e50; }
    table { border-collapse: collapse; width: 100%; margin: 1rem 0; }
    th, td { border: 1px solid #ddd; padding: 0.5rem; text-align: left; font-size: 0.9rem; }
    th { background: #f5f5f5; }
    .block { background: #fdecea; }
    .warn { background: #fff8e1; }
    .summary { display: flex; gap: 2rem; margin: 1rem 0; }
    .summary div { padding: 1rem; border-radius: 8px; background: #f5f5f5; }
  </style>
</head>
<body>
  <h1>Relatório de Conteúdos</h1>
  <div class="summary">
    <div><strong>Bloqueios:</strong> ${blocks.length}</div>
    <div><strong>Avisos:</strong> ${warns.length}</div>
    <div><strong>Total:</strong> ${allFindings.length}</div>
  </div>
  <table>
    <thead>
      <tr><th>#</th><th>Gravidade</th><th>Código</th><th>Caminho</th><th>Mensagem</th></tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>
  ${comparisonSection}
  <script>
    // Filtros básicos
    document.querySelectorAll('button.filter').forEach(btn => {
      btn.addEventListener('click', () => {
        const sev = btn.dataset.severity;
        document.querySelectorAll('tbody tr').forEach(row => {
          row.style.display = (sev === 'all' || row.dataset.severity === sev) ? '' : 'none';
        });
      });
    });
  </script>
</body>
</html>`;
}
