/* skeleton.js - reusable skeleton placeholders and progressive reveal (no dependencies)
   Skeleton builders return HTML strings that mirror the real components, so nothing jumps when content arrives.
   enqueue() reveals components one at a time; lazy() waits until a component is near the screen. */
const Sk = (() => {
  const Q = []; let running = false, io = null;
  const W = ['58%', '78%', '44%', '68%', '52%', '72%'];   // varied bar widths look more natural

  /* ---------- progressive reveal ---------- */
  function drain() {
    const fn = Q.shift();
    if (!fn) { running = false; return; }
    try { fn(); } catch (e) { console.error(e); }
    setTimeout(drain, 110);                                // one component at a time
  }
  const enqueue = fn => { Q.push(fn); if (!running) { running = true; drain(); } };
  const reset = () => { Q.length = 0; if (io) { io.disconnect(); io = null; } };
  function lazy(el, fn) {                                  // below the fold: render only when close to the viewport
    if (!el) return;
    if (!('IntersectionObserver' in window)) return enqueue(fn);
    if (!io) io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); enqueue(e.target._go); } }), { rootMargin: '200px 0px' });
    el._go = fn; io.observe(el);
  }

  /* ---------- skeleton builders ---------- */
  const bar = (w, h, extra = '') => `<span class="sk" style="width:${w};height:${h};${extra}"></span>`;

  function table(cols, rows = 6) {
    let h = '<thead><tr>' + Array.from({ length: cols }, (_, i) => `<th><span class="sk sk-th" style="width:${W[(i + 2) % 6]}"></span></th>`).join('') + '<th><span class="sk sk-th" style="width:56px"></span></th></tr></thead><tbody>';
    for (let r = 0; r < rows; r++) {
      h += '<tr class="sk-row">' + Array.from({ length: cols }, (_, i) => `<td><span class="sk sk-td" style="width:${W[(r + i) % 6]}"></span></td>`).join('') +
        '<td class="act"><span class="sk sk-btn"></span><span class="sk sk-btn"></span></td></tr>';
    }
    return h + '</tbody>';
  }

  const stats = () => ['Total users', 'Managers', 'Sales executives', 'Active', 'Inactive']
    .map(t => `<div class="stat"><b class="sk sk-num"></b><span>${t}</span></div>`).join('');

  const ic = n => `<svg class="ic" aria-hidden="true"><use href="#ic-${n}"/></svg>`;
  const rank = (n = 4) => Array.from({ length: n }, () => bar('100%', '2.6rem', 'margin-bottom:.5rem;border-radius:12px')).join('');

  function dashboard(manager) {
    const bars = [40, 62, 35, 70, 50, 80, 58, 66, 45, 72, 52, 60].map(h => `<span class="sk" style="height:${h}%"></span>`).join('');
    const legend = '<p class="legend"><span><i class="lp"></i>Paid</span><span><i class="ld"></i>Due</span></p>';
    const panel = (t, id, icon) => `<section class="panel"><div class="ph"><h3><span class="ph-ic">${ic(icon)}</span>${t}</h3>${legend}</div><div id="${id}" class="chart-host"><div class="sk-chart">${bars}</div></div></section>`;
    const two = (a, b) => `<div class="grid2">${panel('Daily Sales · Last 30 Days', a, 'trend')}${panel('Monthly Sales · Last 12 Months', b, 'calendar')}</div>`;
    const kpi = '<div class="kpis">' + [['calendar', 'c1', 'Today'], ['calendar', 'c2', 'This month'], ['card', 'c3', 'Paid this month'], ['clock', 'c4', 'Due this month'], ['cart', 'c5', 'Orders this month']]
      .map(([i, c, t]) => `<div class="kpi"><span class="kpi-ic ${c}">${ic(i)}</span><div class="kpi-b"><b class="sk sk-num"></b><span>${t}</span></div><small class="kpi-d">${bar('70%', '.7rem')}</small></div>`).join('') + '</div>';
    const top = `<section class="panel top-p"><div class="ph"><h3><span class="ph-ic gold">${ic('trophy')}</span><span id="topT">Top 10 Sales Executives</span></h3><div class="seg"><button type="button" class="ghost" data-per="month">This Month</button><button type="button" class="ghost" data-per="week">Last 7 Days</button><button type="button" class="ghost" data-per="all">All Time</button></div></div><div class="top-b"><div id="rank">${rank()}</div><aside id="cmp" class="cmp">${bar('100%', '8rem', 'border-radius:14px')}</aside></div></section>`;
    return manager
      ? kpi + two('c_d1', 'c_m1') + top + '<div id="execSec"><h2 class="dh">Per sales executive</h2><div class="pick"><label>Sales executive</label><div id="execHost"><span class="sk sk-select"></span></div><p id="execKpi" class="hint">' + bar('70%', '1rem') + '</p></div>' + two('c_d2', 'c_m2') + '</div>'
      : kpi + two('c_d1', 'c_m1') + top;
  }

  const auth = () => bar('42%', '2rem', 'margin:.2rem 0 1.2rem') +
    ['Username', 'Password'].map(() => bar('28%', '.8rem', 'margin-top:.8rem') + '<span class="sk sk-input"></span>').join('') + '<span class="sk sk-input" style="margin-top:1.1rem"></span>';

  const popup = () => bar('52%', '1.7rem', 'margin:.2rem 0 1.2rem') + bar('30%', '1rem', 'margin-bottom:.8rem') +
    '<div class="sk-kv">' + Array.from({ length: 6 }, () => `<div>${bar('40%', '.7rem')}${bar('75%', '1rem', 'margin-top:.4rem')}</div>`).join('') + '</div>' +
    bar('46%', '1rem', 'margin:1.2rem 0 .8rem') + Array.from({ length: 3 }, () => bar('100%', '2.6rem', 'margin-bottom:.5rem')).join('');

  return { enqueue, lazy, reset, table, stats, dashboard, rank, auth, popup, ic };
})();
