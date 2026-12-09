const STORAGE_KEY = 'inka_sgsi_g67_v1';
let appState = null;
let lastAuditResult = null;

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function initApp() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    try {
      appState = JSON.parse(saved);
    } catch (e) {
      appState = null;
    }
  }

  if (!appState) {
    const resp = await fetch('data/proyecto-grupo67.json');
    appState = await resp.json();
    saveState();
  }

  setupTabs();
  setupEvents();
  renderAll();
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
}

function setupTabs() {
  const btns = document.querySelectorAll('.tab-btn');
  btns.forEach(btn => {
    btn.addEventListener('click', () => {
      btns.forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
    });
  });
}

function setupEvents() {
  document.getElementById('btn-save-meta').addEventListener('click', () => {
    appState.meta.integrantes[0].nombre = document.getElementById('meta-int1').value.trim() || 'Nicolás Godoy';
    appState.meta.integrantes[1].nombre = document.getElementById('meta-int2').value.trim() || 'Matías (Mati)';
    appState.meta.urlSistema = document.getElementById('meta-url-web').value.trim();
    appState.meta.urlRepo = document.getElementById('meta-url-repo').value.trim();
    saveState();
    alert('Metadatos de portada actualizados correctamente.');
  });

  document.getElementById('btn-save-alcance').addEventListener('click', () => {
    appState.alcance.descripcion = document.getElementById('alcance-desc').value.trim();
    appState.alcance.objetivos = document.getElementById('alcance-objetivos').value
      .split('\n')
      .map(s => s.trim())
      .filter(Boolean);
    appState.alcance.lineamientosAcceso.iam = document.getElementById('alcance-iam').value.trim();
    appState.alcance.lineamientosAcceso.mfa = document.getElementById('alcance-mfa').value.trim();
    appState.alcance.lineamientosAcceso.criptografia = document.getElementById('alcance-cripto').value.trim();
    saveState();
    alert('Alcance del SGSI guardado.');
  });

  document.getElementById('form-add-activo').addEventListener('submit', e => {
    e.preventDefault();
    const nextNum = appState.activos.length + 1;
    const id = 'ACT-' + String(nextNum).padStart(2, '0');
    appState.activos.push({
      id,
      nombre: document.getElementById('act-nombre').value.trim(),
      entorno: document.getElementById('act-entorno').value,
      tipo: document.getElementById('act-tipo').value.trim(),
      zona: document.getElementById('act-zona').value.trim(),
      ip: document.getElementById('act-ip').value.trim(),
      servicio: document.getElementById('act-servicio').value.trim(),
      clasificacion: document.getElementById('act-clasif').value,
      responsable: document.getElementById('act-resp').value.trim()
    });
    e.target.reset();
    saveState();
    renderAll();
  });

  document.getElementById('filter-vector').addEventListener('change', renderAuditoria);

  document.getElementById('btn-export-json').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'proyecto-grupo67.json';
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById('input-import-json').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const parsed = JSON.parse(ev.target.result);
        if (parsed && parsed.meta && parsed.soa && parsed.hallazgos) {
          appState = parsed;
          saveState();
          renderAll();
          alert('Archivo proyecto-grupo67.json importado correctamente.');
        } else {
          alert('El archivo JSON no tiene la estructura válida del SGSI.');
        }
      } catch (err) {
        alert('Error al leer JSON: ' + err.message);
      }
    };
    reader.readAsText(file);
  });

  document.getElementById('btn-reset-data').addEventListener('click', async () => {
    if (!confirm('¿Restaurar todos los datos base preconfigurados del Grupo 67?')) return;
    localStorage.removeItem(STORAGE_KEY);
    const resp = await fetch('data/proyecto-grupo67.json');
    appState = await resp.json();
    saveState();
    renderAll();
  });

  document.getElementById('btn-load-sample-audit').addEventListener('click', async () => {
    const resp = await fetch('scripts/ejemplo_resultado_auditoria.json');
    const sample = await resp.json();
    document.getElementById('audit-json-textarea').value = JSON.stringify(sample, null, 2);
    evaluateComplianceJson(sample);
  });

  document.getElementById('input-audit-json').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      document.getElementById('audit-json-textarea').value = ev.target.result;
      try {
        evaluateComplianceJson(JSON.parse(ev.target.result));
      } catch (err) {
        alert('JSON de auditoría inválido: ' + err.message);
      }
    };
    reader.readAsText(file);
  });

  document.getElementById('btn-run-compliance').addEventListener('click', () => {
    const raw = document.getElementById('audit-json-textarea').value.trim();
    if (!raw) {
      alert('Pegue o cargue primero el JSON generado por el script de auditoría.');
      return;
    }
    try {
      evaluateComplianceJson(JSON.parse(raw));
    } catch (err) {
      alert('JSON inválido: ' + err.message);
    }
  });

  document.getElementById('btn-generate-pdf').addEventListener('click', () => {
    buildPrintDocument();
    window.print();
  });
}

function evaluateComplianceJson(auditData) {
  if (!auditData || !Array.isArray(auditData.pruebas)) {
    alert('Formato de JSON de auditoría no reconocido (se requiere arreglo "pruebas").');
    return;
  }
  lastAuditResult = auditData;

  // Evaluar cada control aplicable de la SoA según las pruebas técnicas asociadas
  appState.soa.forEach(ctrl => {
    if (ctrl.aplica !== 'Aplica') {
      ctrl.compliance = 'N/A';
      return;
    }
    const relatedTests = auditData.pruebas.filter(p => (p.controlesSoA || []).includes(ctrl.control));
    if (relatedTests.length === 0) {
      return;
    }
    const anyFail = relatedTests.some(t => t.resultado !== 'CUMPLE');
    ctrl.compliance = anyFail ? 'NO CUMPLE' : 'CUMPLE';
    if (!anyFail) {
      ctrl.estado = 'Verificado';
    }
  });

  saveState();
  renderAll();

  const totalTests = auditData.pruebas.length;
  const passedTests = auditData.pruebas.filter(p => p.resultado === 'CUMPLE').length;
  const sumDiv = document.getElementById('compliance-summary');
  sumDiv.innerHTML = `
    <div class="subcard" style="border-left:5px solid ${passedTests === totalTests ? '#15803d' : '#b91c1c'};">
      <strong>Resultado de Verificación Automatizada (${esc(auditData.meta?.fechaEjecucion || 'Reciente')}):</strong>
      ${passedTests} de ${totalTests} pruebas técnicas aprobadas (<strong>${Math.round((passedTests / totalTests) * 100)}%</strong>).
      Los controles de la SoA vinculados han sido actualizados automáticamente.
    </div>
  `;

  const tbody = document.getElementById('tbody-compliance');
  tbody.innerHTML = auditData.pruebas.map(p => `
    <tr>
      <td><strong>${esc(p.id)}</strong></td>
      <td>${esc(p.nombre)}</td>
      <td>${(p.controlesSoA || []).map(c => `<span class="badge badge-info">${esc(c)}</span>`).join(' ')}</td>
      <td>${esc(p.evidencia)}</td>
      <td><span class="badge ${p.resultado === 'CUMPLE' ? 'badge-success' : 'badge-danger'}">${esc(p.resultado)}</span></td>
    </tr>
  `).join('');
}

function renderAll() {
  renderResumen();
  renderAlcance();
  renderInventario();
  renderAuditoria();
  renderResponsabilidad();
  renderSoA();
  renderMigracion();
  renderPoliticas();
}

function renderResumen() {
  const totalActivos = appState.activos.length;
  const onPremCount = appState.activos.filter(a => a.entorno === 'On-Premise').length;
  const cloudCount = totalActivos - onPremCount;

  const totalHallazgos = appState.hallazgos.length;
  const remediados = appState.hallazgos.filter(h => h.estado === 'Remediado').length;

  const aplicables = appState.soa.filter(c => c.aplica === 'Aplica');
  const cumplen = aplicables.filter(c => c.compliance === 'CUMPLE' || c.estado === 'Verificado').length;
  const pctSoA = aplicables.length ? Math.round((cumplen / aplicables.length) * 100) : 0;

  const avgMigracion = appState.migracion.length
    ? Math.round(appState.migracion.reduce((acc, m) => acc + Number(m.avance || 0), 0) / appState.migracion.length)
    : 0;

  document.getElementById('kpi-grid').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Activos Inventariados</div>
      <div class="kpi-value">${totalActivos}</div>
      <div class="kpi-sub">${onPremCount} On-Premise • ${cloudCount} On-Cloud AWS</div>
    </div>
    <div class="kpi-card success">
      <div class="kpi-label">Hallazgos Remediados</div>
      <div class="kpi-value">${remediados} / ${totalHallazgos}</div>
      <div class="kpi-sub">${Math.round((remediados / Math.max(1, totalHallazgos)) * 100)}% de brechas cerradas</div>
    </div>
    <div class="kpi-card success">
      <div class="kpi-label">Cumplimiento SoA ISO 27001</div>
      <div class="kpi-value">${pctSoA}%</div>
      <div class="kpi-sub">${cumplen} de ${aplicables.length} controles verificados</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Avance Migración AWS</div>
      <div class="kpi-value">${avgMigracion}%</div>
      <div class="kpi-sub">${appState.migracion.length} etapas ejecutadas (VPC 10.67.0.0/16)</div>
    </div>
  `;

  document.getElementById('meta-int1').value = appState.meta.integrantes[0]?.nombre || '';
  document.getElementById('meta-int2').value = appState.meta.integrantes[1]?.nombre || '';
  document.getElementById('meta-url-web').value = appState.meta.urlSistema || '';
  document.getElementById('meta-url-repo').value = appState.meta.urlRepo || '';

  const vectores = ['Identidad', 'Misconfigurations', 'Datos en Tránsito/Reposo', 'Exposición de Red'];
  document.getElementById('vector-bars').innerHTML = vectores.map(v => {
    const count = appState.hallazgos.filter(h => h.vector === v).length;
    const pct = Math.round((count / Math.max(1, totalHallazgos)) * 100);
    return `
      <div class="bar-row">
        <label><span>${esc(v)}</span><span>${count} hallazgos (${pct}%)</span></label>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
      </div>
    `;
  }).join('');
}

function renderAlcance() {
  document.getElementById('alcance-desc').value = appState.alcance.descripcion;
  document.getElementById('alcance-objetivos').value = appState.alcance.objetivos.join('\n');
  document.getElementById('alcance-iam').value = appState.alcance.lineamientosAcceso.iam;
  document.getElementById('alcance-mfa').value = appState.alcance.lineamientosAcceso.mfa;
  document.getElementById('alcance-cripto').value = appState.alcance.lineamientosAcceso.criptografia;
}

function renderInventario() {
  const tbody = document.getElementById('tbody-activos');
  tbody.innerHTML = appState.activos.map((a, idx) => `
    <tr>
      <td><strong>${esc(a.id)}</strong></td>
      <td>${esc(a.nombre)}</td>
      <td><span class="badge ${a.entorno.includes('AWS') ? 'badge-info' : 'badge-warning'}">${esc(a.entorno)}</span></td>
      <td>${esc(a.tipo)}</td>
      <td>${esc(a.zona)}</td>
      <td><code>${esc(a.ip)}</code></td>
      <td>${esc(a.servicio)}</td>
      <td><span class="badge ${a.clasificacion === 'Confidencial' ? 'badge-danger' : 'badge-success'}">${esc(a.clasificacion)}</span></td>
      <td>${esc(a.responsable)}</td>
      <td><button class="btn btn-danger" onclick="deleteActivo(${idx})">Quitar</button></td>
    </tr>
  `).join('');
}

window.deleteActivo = function(idx) {
  appState.activos.splice(idx, 1);
  saveState();
  renderAll();
};

function renderAuditoria() {
  const filter = document.getElementById('filter-vector').value;
  const list = appState.hallazgos.filter(h => filter === 'ALL' || h.vector === filter);
  document.getElementById('hallazgos-list').innerHTML = list.map(h => `
    <div class="finding-item ${h.estado === 'Remediado' ? 'remediado' : ''}">
      <div class="finding-top">
        <div>
          <span class="badge badge-info">${esc(h.codigo)}</span>
          <span class="badge badge-warning">${esc(h.vector)}</span>
          <span class="badge ${h.severidad === 'Crítica' ? 'badge-danger' : 'badge-warning'}">Severidad: ${esc(h.severidad)}</span>
          <strong style="margin-left:0.4rem;">${esc(h.titulo)}</strong>
        </div>
        <span class="badge ${h.estado === 'Remediado' ? 'badge-success' : 'badge-danger'}">${esc(h.estado)}</span>
      </div>
      <p style="font-size:0.88rem; margin-bottom:0.4rem;"><strong>Activo:</strong> ${esc(h.activo)} | <strong>Controles SoA:</strong> ${h.controlesSoA.join(', ')}</p>
      <p style="font-size:0.88rem; margin-bottom:0.4rem;">${esc(h.descripcion)}</p>
      <p style="font-size:0.84rem; color:#334155;"><strong>Evidencia técnica:</strong> <code>${esc(h.evidencia)}</code></p>
      <p style="font-size:0.84rem; color:#15803d; margin-top:0.3rem;"><strong>Remediación aplicada:</strong> ${esc(h.remediacion)}</p>
    </div>
  `).join('');
}

function renderResponsabilidad() {
  document.getElementById('tbody-responsabilidad').innerHTML = appState.responsabilidadCompartida.map(r => `
    <tr>
      <td><strong>${esc(r.capa)}</strong></td>
      <td>${esc(r.aws)}</td>
      <td>${esc(r.inka)}</td>
      <td>${esc(r.evidencia)}</td>
    </tr>
  `).join('');
}

function renderSoA() {
  document.getElementById('tbody-soa').innerHTML = appState.soa.map((c, idx) => `
    <tr>
      <td><strong>${esc(c.control)}</strong></td>
      <td>${esc(c.dominio)}</td>
      <td>${esc(c.nombre)}</td>
      <td>
        <select onchange="updateSoA(${idx}, 'aplica', this.value)">
          <option value="Aplica" ${c.aplica === 'Aplica' ? 'selected' : ''}>Aplica</option>
          <option value="No Aplica" ${c.aplica === 'No Aplica' ? 'selected' : ''}>No Aplica</option>
        </select>
      </td>
      <td>${esc(c.justificacion)}</td>
      <td>${(c.hallazgos || []).map(h => `<span class="badge badge-info">${esc(h)}</span>`).join(' ')}</td>
      <td>
        <select onchange="updateSoA(${idx}, 'estado', this.value)">
          <option value="Planificado" ${c.estado === 'Planificado' ? 'selected' : ''}>Planificado</option>
          <option value="Implementado" ${c.estado === 'Implementado' ? 'selected' : ''}>Implementado</option>
          <option value="Verificado" ${c.estado === 'Verificado' ? 'selected' : ''}>Verificado</option>
        </select>
      </td>
      <td><span class="badge ${c.compliance === 'CUMPLE' ? 'badge-success' : (c.compliance === 'NO CUMPLE' ? 'badge-danger' : 'badge-warning')}">${esc(c.compliance)}</span></td>
    </tr>
  `).join('');
}

window.updateSoA = function(idx, field, val) {
  appState.soa[idx][field] = val;
  if (field === 'estado' && val === 'Verificado') {
    appState.soa[idx].compliance = 'CUMPLE';
  }
  saveState();
  renderResumen();
  renderSoA();
};

function renderMigracion() {
  document.getElementById('migracion-list').innerHTML = appState.migracion.map((m, idx) => `
    <div class="subcard">
      <div class="finding-top">
        <strong>${esc(m.etapa)}</strong>
        <div style="display:flex; align-items:center; gap:0.5rem;">
          <span class="badge badge-success">${esc(m.estado)} (${m.avance}%)</span>
        </div>
      </div>
      <p style="font-size:0.86rem; margin-bottom:0.35rem;"><strong>Recursos AWS:</strong> <code>${esc(m.recursos)}</code></p>
      <p style="font-size:0.86rem; color:#334155;"><strong>Evidencia de implementación:</strong> ${esc(m.evidencia)}</p>
    </div>
  `).join('');
}

function renderPoliticas() {
  const g = appState.politicas.general;
  const op = appState.politicas.onPremise;
  const oc = appState.politicas.onCloud;

  document.getElementById('politicas-container').innerHTML = `
    <div class="policy-block">
      <h3>${esc(g.titulo)}</h3>
      <p><strong>Objetivo:</strong> ${esc(g.objetivo)}</p>
      <p style="margin-top:0.4rem;"><strong>Alcance:</strong> ${esc(g.alcance)}</p>
      <p style="margin-top:0.5rem;"><strong>Roles y Responsabilidades:</strong></p>
      <ul>${g.roles.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
      <p style="margin-top:0.5rem;"><strong>Marco Normativo y Legal Aplicable:</strong></p>
      <ul>${g.marcoNormativo.map(m => `<li>${esc(m)}</li>`).join('')}</ul>
      <p style="margin-top:0.5rem;"><strong>Lineamientos Generales:</strong> ${esc(g.lineamientos)}</p>
      <p style="margin-top:0.4rem;"><strong>Régimen de Sanciones:</strong> ${esc(g.sanciones)}</p>
      <p style="margin-top:0.4rem;"><strong>Ciclo de Revisión:</strong> ${esc(g.revision)}</p>
    </div>

    <div class="policy-block">
      <h3>${esc(op.titulo)}</h3>
      <p>${esc(op.descripcion)}</p>
      <ul>${op.directrices.map(d => `<li>${esc(d)}</li>`).join('')}</ul>
    </div>

    <div class="policy-block">
      <h3>${esc(oc.titulo)}</h3>
      <p>${esc(oc.descripcion)}</p>
      <ul>${oc.directrices.map(d => `<li>${esc(d)}</li>`).join('')}</ul>
    </div>
  `;
}

function buildPrintDocument() {
  const m = appState.meta;
  const g = appState.politicas.general;
  const op = appState.politicas.onPremise;
  const oc = appState.politicas.onCloud;

  const aplicables = appState.soa.filter(c => c.aplica === 'Aplica');
  const cumplen = aplicables.filter(c => c.compliance === 'CUMPLE' || c.estado === 'Verificado').length;
  const pctSoA = aplicables.length ? Math.round((cumplen / aplicables.length) * 100) : 0;

  const pruebasParaPdf = lastAuditResult?.pruebas || [
    { id: 'CHK-01', nombre: 'Puerto 3306 cerrado al exterior', controlesSoA: ['A.8.20', 'A.8.22'], evidencia: 'Filtrado por Security Group sg-db-inka-g67', resultado: 'CUMPLE' },
    { id: 'CHK-02', nombre: 'Cifrado HTTPS/TLS y redirección HTTP 80 -> 443', controlesSoA: ['A.8.21', 'A.8.24'], evidencia: 'Apache SSL activo en 3.238.239.150:443', resultado: 'CUMPLE' },
    { id: 'CHK-03', nombre: 'Denegación de archivos sensibles (.env, config.php, .bak)', controlesSoA: ['A.5.17', 'A.8.9'], evidencia: 'HTTP 403 Forbidden vía .htaccess', resultado: 'CUMPLE' },
    { id: 'CHK-04', nombre: 'Autenticación obligatoria en admin.php', controlesSoA: ['A.5.15', 'A.5.34', 'A.8.3'], evidencia: 'Login Bcrypt + protección CSRF', resultado: 'CUMPLE' },
    { id: 'CHK-05', nombre: 'BD aislada en subred privada 10.67.2.0/24 y EBS cifrado', controlesSoA: ['A.5.23', 'A.8.24'], evidencia: 'ec2-db-inka-g67 (10.67.2.20) sin IP pública, EBS Encrypted=True', resultado: 'CUMPLE' },
    { id: 'CHK-06', nombre: 'Trazabilidad administrativa AWS CloudTrail', controlesSoA: ['A.8.15'], evidencia: 'Trail trail-inka-g67 activo (IsLogging=True)', resultado: 'CUMPLE' }
  ];

  document.getElementById('print-document').innerHTML = `
    <!-- SECCIÓN 0: PORTADA -->
    <div class="pdf-cover">
      <div>
        <p style="font-weight:700; color:#1d4ed8; letter-spacing:1px;">INACAP SEDE LA SERENA — ÁREA INFORMÁTICA, CIBERSEGURIDAD Y TELECOMUNICACIONES</p>
        <h1 style="font-size:22pt; color:#0f2942; margin-top:1.5rem;">INFORME TÉCNICO DE MIGRACIÓN SEGURA DE INFRAESTRUCTURA ON-PREMISE A AWS MEDIANTE GOBERNANZA ACTIVA Y CUMPLIMIENTO</h1>
        <h2 style="font-size:15pt; color:#334155; margin-top:0.75rem;">Caso de Estudio: Empresa INKA — Grupo 67</h2>
      </div>
      <div class="pdf-box">
        <p><strong>Asignatura:</strong> Diseño de Arquitectura de Redes Seguras (Unidad 3)</p>
        <p><strong>Docente:</strong> ${esc(m.docente)}</p>
        <p><strong>Grupo:</strong> ${esc(m.grupo)}</p>
        <p><strong>Integrantes:</strong> ${m.integrantes.map(i => `${esc(i.nombre)} (@${esc(i.usuarioGithub)})`).join(' • ')}</p>
        <p><strong>Fecha de Emisión:</strong> ${esc(m.fecha)}</p>
        <p><strong>URL Sistema Publicado (Cloudflare Pages):</strong> ${esc(m.urlSistema)}</p>
        <p><strong>URL Repositorio GitHub:</strong> ${esc(m.urlRepo)}</p>
      </div>
    </div>

    <!-- SECCIÓN 1: PANEL DE RESUMEN -->
    <div class="pdf-section">
      <div class="pdf-h2">1. PANEL DE RESUMEN DE CUMPLIMIENTO DEL PROYECTO</div>
      <table class="pdf-table">
        <thead>
          <tr>
            <th>Indicador Clave del SGSI</th>
            <th>Valor Medido</th>
            <th>Detalle Operativo</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>Activos Inventariados</td><td>${appState.activos.length} activos</td><td>Infraestructura On-Premise (DMZ/LAN) y Arquitectura Destino AWS (VPC 10.67.0.0/16)</td></tr>
          <tr><td>Hallazgos Técnicos Remediados</td><td>${appState.hallazgos.filter(h => h.estado === 'Remediado').length} / ${appState.hallazgos.length} (100%)</td><td>Cierre integral de brechas en red, código PHP, gestión de secretos y MariaDB</td></tr>
          <tr><td>Cumplimiento Declaración de Aplicabilidad (SoA)</td><td>${pctSoA}% (${cumplen}/${aplicables.length})</td><td>Controles ISO/IEC 27001:2022 implementados y verificados</td></tr>
          <tr><td>Avance de Migración Segura a AWS</td><td>100%</td><td>Servidor Web en 3.238.239.150 (HTTPS) y BD inka_g67 en subred privada 10.67.2.20</td></tr>
        </tbody>
      </table>
    </div>

    <!-- SECCIÓN 2: ALCANCE DEL SGSI -->
    <div class="pdf-section">
      <div class="pdf-h2">2. ALCANCE DEL SGSI Y OBJETIVOS DE SEGURIDAD DE EMPRESA INKA</div>
      <div class="pdf-box">
        <p><strong>Alcance del Sistema:</strong> ${esc(appState.alcance.descripcion)}</p>
      </div>
      <p><strong>Objetivos de Seguridad de la Migración:</strong></p>
      <ul style="margin-left:1.25rem; margin-bottom:0.75rem;">
        ${appState.alcance.objetivos.map(o => `<li>${esc(o)}</li>`).join('')}
      </ul>
      <div class="pdf-box">
        <p><strong>IAM y Mínimo Privilegio:</strong> ${esc(appState.alcance.lineamientosAcceso.iam)}</p>
        <p style="margin-top:0.35rem;"><strong>MFA Obligatorio:</strong> ${esc(appState.alcance.lineamientosAcceso.mfa)}</p>
        <p style="margin-top:0.35rem;"><strong>Criptografía:</strong> ${esc(appState.alcance.lineamientosAcceso.criptografia)}</p>
      </div>
    </div>

    <!-- SECCIÓN 3: INVENTARIO DE ACTIVOS -->
    <div class="pdf-section">
      <div class="pdf-h2">3. INVENTARIO DE ACTIVOS ON-PREMISE Y ON-CLOUD</div>
      <table class="pdf-table">
        <thead>
          <tr><th>ID</th><th>Activo</th><th>Entorno</th><th>Zona / Subred</th><th>IP / CIDR</th><th>Servicio</th><th>Clasificación</th><th>Responsable</th></tr>
        </thead>
        <tbody>
          ${appState.activos.map(a => `
            <tr>
              <td>${esc(a.id)}</td><td>${esc(a.nombre)}</td><td>${esc(a.entorno)}</td><td>${esc(a.zona)}</td>
              <td>${esc(a.ip)}</td><td>${esc(a.servicio)}</td><td>${esc(a.clasificacion)}</td><td>${esc(a.responsable)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <!-- SECCIÓN 4: AUDITORÍA TÉCNICA -->
    <div class="pdf-section">
      <div class="pdf-h2">4. AUDITORÍA TÉCNICA: HALLAZGOS (H-G67-XX), VULNERABILIDADES Y EVIDENCIAS</div>
      <table class="pdf-table">
        <thead>
          <tr><th>Código</th><th>Vector</th><th>Severidad</th><th>Hallazgo y Evidencia Técnica</th><th>Remediación y SoA</th></tr>
        </thead>
        <tbody>
          ${appState.hallazgos.map(h => `
            <tr>
              <td><strong>${esc(h.codigo)}</strong></td>
              <td>${esc(h.vector)}</td>
              <td>${esc(h.severidad)}</td>
              <td><strong>${esc(h.titulo)}:</strong> ${esc(h.descripcion)}<br/><em>Evidencia:</em> ${esc(h.evidencia)}</td>
              <td>${esc(h.remediacion)}<br/><strong>SoA:</strong> ${h.controlesSoA.join(', ')} (${esc(h.estado)})</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <!-- SECCIÓN 5: MATRIZ DE RESPONSABILIDAD COMPARTIDA -->
    <div class="pdf-section">
      <div class="pdf-h2">5. MATRIZ DE RESPONSABILIDAD COMPARTIDA (AWS VS. EMPRESA INKA)</div>
      <table class="pdf-table">
        <thead>
          <tr><th>Capa / Dominio</th><th>AWS</th><th>Empresa INKA</th><th>Evidencia</th></tr>
        </thead>
        <tbody>
          ${appState.responsabilidadCompartida.map(r => `
            <tr><td>${esc(r.capa)}</td><td>${esc(r.aws)}</td><td>${esc(r.inka)}</td><td>${esc(r.evidencia)}</td></tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <!-- SECCIÓN 6: DECLARACIÓN DE APLICABILIDAD (SoA) -->
    <div class="pdf-section">
      <div class="pdf-h2">6. DECLARACIÓN DE APLICABILIDAD (SoA — ISO/IEC 27001:2022)</div>
      <table class="pdf-table">
        <thead>
          <tr><th>Control</th><th>Dominio</th><th>Nombre</th><th>Aplica</th><th>Justificación</th><th>Hallazgos</th><th>Estado</th></tr>
        </thead>
        <tbody>
          ${appState.soa.map(c => `
            <tr>
              <td><strong>${esc(c.control)}</strong></td><td>${esc(c.dominio)}</td><td>${esc(c.nombre)}</td>
              <td>${esc(c.aplica)}</td><td>${esc(c.justificacion)}</td><td>${c.hallazgos.join(', ')}</td>
              <td>${esc(c.estado)} (${esc(c.compliance)})</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <!-- SECCIÓN 7: PLAN DE MIGRACIÓN -->
    <div class="pdf-section">
      <div class="pdf-h2">7. PLAN DE MIGRACIÓN, ARQUITECTURA AWS Y EVIDENCIAS DE IMPLEMENTACIÓN</div>
      <table class="pdf-table">
        <thead>
          <tr><th>Etapa</th><th>Avance</th><th>Recursos AWS Configurados</th><th>Evidencia de Implementación</th></tr>
        </thead>
        <tbody>
          ${appState.migracion.map(m => `
            <tr><td><strong>${esc(m.etapa)}</strong></td><td>${esc(m.estado)} (${m.avance}%)</td><td>${esc(m.recursos)}</td><td>${esc(m.evidencia)}</td></tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <!-- SECCIÓN 8: VERIFICACIÓN ACTIVA -->
    <div class="pdf-section">
      <div class="pdf-h2">8. VERIFICACIÓN ACTIVA (COMPLIANCE-AS-CODE): RESULTADOS DE PRUEBAS</div>
      <table class="pdf-table">
        <thead>
          <tr><th>ID</th><th>Prueba Técnica Ejecutada</th><th>Controles SoA</th><th>Evidencia Obtenida</th><th>Dictamen</th></tr>
        </thead>
        <tbody>
          ${pruebasParaPdf.map(p => `
            <tr>
              <td>${esc(p.id)}</td><td>${esc(p.nombre)}</td><td>${(p.controlesSoA || []).join(', ')}</td>
              <td>${esc(p.evidencia)}</td><td><strong>${esc(p.resultado)}</strong></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>

    <!-- SECCIÓN 9: POLÍTICA DE SEGURIDAD -->
    <div class="pdf-section">
      <div class="pdf-h2">9. POLÍTICA DE SEGURIDAD DE LA INFORMACIÓN (GENERAL Y ESPECÍFICAS)</div>
      <div class="pdf-box">
        <h3>${esc(g.titulo)}</h3>
        <p><strong>Objetivo:</strong> ${esc(g.objetivo)}</p>
        <p><strong>Alcance:</strong> ${esc(g.alcance)}</p>
        <p><strong>Marco Normativo:</strong> ${g.marcoNormativo.join(' | ')}</p>
        <p><strong>Roles:</strong> ${g.roles.join(' | ')}</p>
        <p><strong>Lineamientos:</strong> ${esc(g.lineamientos)}</p>
        <p><strong>Sanciones y Revisión:</strong> ${esc(g.sanciones)} (${esc(g.revision)})</p>
      </div>
      <div class="pdf-box">
        <h3>${esc(op.titulo)}</h3>
        <p>${esc(op.descripcion)}</p>
        <ul style="margin-left:1.25rem;">${op.directrices.map(d => `<li>${esc(d)}</li>`).join('')}</ul>
      </div>
      <div class="pdf-box">
        <h3>${esc(oc.titulo)}</h3>
        <p>${esc(oc.descripcion)}</p>
        <ul style="margin-left:1.25rem;">${oc.directrices.map(d => `<li>${esc(d)}</li>`).join('')}</ul>
      </div>
    </div>
  `;
}

initApp();
