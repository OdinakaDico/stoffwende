/* Standalone search, planning and interface price estimates. */
(() => {
  'use strict';
  const P = window.StoffwendePricing;
  if (!P) return;
  const read = e => ({ price:Number(e.dataset.price), stock:Number(e.dataset.stock), min:Number(e.dataset.minimum), step:Number(e.dataset.step), deliveryMinimum:Number(e.dataset.deliveryMinimum), shipping:Number(e.dataset.shipping), pickup:e.dataset.pickup==='1', delivery:e.dataset.delivery==='1' });
  const root = document.querySelector('[data-marketplace]');
  let cards = root ? [...root.querySelectorAll('[data-fabric-card]')] : [];
  const supplierView = document.body.dataset.role === 'supplier';
  const selected = new Set(); let planning = false;
  const savedFilter = root?.querySelector('[data-saved-filter]');
  const savedOnly = root?.querySelector('#saved-only');
  const bookmarkStatus = root?.querySelector('[data-bookmark-status]');
  let savedIds = null;
  let sessionVersion = 0;

  function showBookmark(card) {
    if (!savedFilter) return;
    let button = card.querySelector('[data-bookmark]');
    if (!savedIds) {
      button?.remove();
      return;
    }
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'details-link';
      button.dataset.bookmark = '';
      card.querySelector('.card-bottom').prepend(button);
    }
    const saved = savedIds.has(Number(card.dataset.fabricId));
    button.textContent = saved ? 'Saved' : 'Save fabric';
    button.setAttribute('aria-pressed', String(saved));
  }

  document.addEventListener('stoffwende:buyer-session', async event => {
    if (!savedFilter) return;
    const version = ++sessionVersion;
    savedIds = null;
    savedOnly.checked = false;
    savedFilter.hidden = true;
    render();
    if (!event.detail.signedIn) return;
    try {
      const response = await fetch('/api/buyers/bookmarks', {cache: 'no-store'});
      if (!response.ok) throw new Error();
      const ids = await response.json();
      if (version !== sessionVersion) return;
      savedIds = new Set(ids);
      savedFilter.hidden = false;
      render();
    } catch {
      bookmarkStatus.textContent = 'Could not load saved fabrics. Refresh to try again.';
    }
  });

  root?.addEventListener('click', async event => {
    const button = event.target.closest('[data-bookmark]');
    if (!button || !savedIds || button.disabled) return;
    const version = sessionVersion;
    const id = Number(button.closest('[data-fabric-card]').dataset.fabricId);
    const removing = savedIds.has(id);
    button.disabled = true;
    try {
      const response = await fetch('/api/buyers/bookmarks/' + id, {method: removing ? 'DELETE' : 'PUT'});
      if (!response.ok) throw new Error();
      if (version !== sessionVersion) return;
      if (removing) savedIds.delete(id);
      else savedIds.add(id);
      bookmarkStatus.textContent = removing ? 'Fabric removed from saved fabrics.' : 'Fabric saved.';
      render();
    } catch {
      bookmarkStatus.textContent = 'Could not update saved fabrics. Check your sign-in and try again.';
    } finally {
      button.disabled = false;
    }
  });
  const target = () => Number(document.getElementById('target-quantity')?.value || 5);
  const method = () => document.getElementById('plan-method')?.value || 'pickup';
  function estimate(card) { const f=read(card), q=P.suggestedQuantity(f,target(),method()); return {...P.quote(f,q,method()),quantity:q}; }
  function compare() {
    const tray=document.getElementById('compare-tray'); if(!tray)return;
    tray.hidden=!planning||selected.size===0;
    document.getElementById('compare-count').textContent=`${selected.size} fabrics selected`;
    document.getElementById('compare-open').disabled=selected.size<2;
    const tbody=document.querySelector('#comparison-table tbody'); tbody.replaceChildren();
    selected.forEach(card=>{
      const q=estimate(card),row=document.createElement('tr');
      for(const value of [card.dataset.name,`${q.quantity} m`,q.ok?P.euro(q.subtotal):'Unavailable',q.ok?P.euro(q.shipping):'—',q.ok?P.euro(q.total):'—']){const cell=document.createElement('td');cell.textContent=value;row.append(cell);}tbody.append(row);
    });
  }
  function render() {
    if(!root)return;
    const search=(root.querySelector('#search')?.value||'').toLocaleLowerCase().trim();
    const types=supplierView?[]:[...root.querySelectorAll('[name="fabric_type"]:checked')].map(i=>i.value);
    const regions=supplierView?[]:[...root.querySelectorAll('[name="region"]:checked')].map(i=>i.value);
    const price=supplierView?Infinity:Number(root.querySelector('#max-price')?.value??Infinity);
    const small=!supplierView&&root.querySelector('#small-min')?.checked;
    const fulfilment=supplierView?'any':root.querySelector('[name="fulfilment_filter"]:checked')?.value||'any';
    const sort=supplierView?'featured':root.querySelector('#sort')?.value||'featured';
    const label=document.getElementById('price-label');if(label&&!supplierView)label.textContent=P.euro(price);
    let count=0;
    cards.forEach(card=>{
      const f=read(card);
      showBookmark(card);
      card.hidden=!( (!savedOnly?.checked || savedIds?.has(Number(card.dataset.fabricId))) && card.dataset.search.toLocaleLowerCase().includes(search)&&(!types.length||types.includes(card.dataset.type))&&(!regions.length||regions.includes(card.dataset.region))&&f.price<=price&&(!small||f.min<=5)&&(fulfilment==='any'||f[fulfilment]));
      if(!card.hidden)count++;
      if(planning){const q=estimate(card);card.querySelector('[data-card-quantity]').textContent=`${q.quantity} m · ${method()}`;card.querySelector('[data-card-total]').textContent=q.ok?P.euro(q.total)+' total':'Unavailable';}
    });
    const sorted=[...cards].sort((a,b)=>sort==='price'?read(a).price-read(b).price:sort==='minimum'?read(a).min-read(b).min:sort==='stock'?read(b).stock-read(a).stock:sort==='total'?(estimate(a).ok?estimate(a).total:Infinity)-(estimate(b).ok?estimate(b).total:Infinity):cards.indexOf(a)-cards.indexOf(b));
    sorted.forEach(c=>document.getElementById('products').append(c));
    document.getElementById('results-count').textContent=supplierView?`${count} listing${count===1?'':'s'}`:`${count} fabric${count===1?'':'s'} with a future`;
    document.getElementById('no-results').hidden=cards.length===0||count>0;
    compare();
  }
  function syncPriceRange() {
    if (!root || supplierView || !cards.length) return;
    const slider=root.querySelector('#max-price');if(!slider)return;
    const wasMaximum=Number(slider.value)>=Number(slider.max);
    const max=Math.max(1,Math.ceil(Math.max(...cards.map(card=>read(card).price))*2)/2);
    slider.max=String(max);
    if(wasMaximum||Number(slider.value)>max)slider.value=String(max);
    const end=root.querySelector('.range-ends span:last-child');if(end)end.textContent=P.euro(max);
  }
  function reset() {
    root.querySelector('#search').value='';
    root.querySelectorAll('input[type="checkbox"]').forEach(i=>{i.checked=i.id==='all-regions';});
    const price=root.querySelector('#max-price');if(price)price.value=price.max;
    const any=root.querySelector('[name="fulfilment_filter"][value="any"]');if(any)any.checked=true;
    const sort=root.querySelector('#sort');if(sort)sort.value='featured';
    selected.clear();render();
  }
  if(root){
    root.addEventListener('input',e=>{if(e.target.matches('#search,#max-price,#target-quantity'))render();});
    root.addEventListener('change',e=>{
      if(e.target.matches('[data-compare-card]')){if(supplierView)return;const card=e.target.closest('[data-fabric-card]');if(e.target.checked&&selected.size<3)selected.add(card);else{e.target.checked=false;selected.delete(card);}compare();return;}
      if(e.target.id==='all-regions'&&e.target.checked)root.querySelectorAll('[name="region"]').forEach(i=>{i.checked=false;});
      if(e.target.name==='region')root.querySelector('#all-regions').checked=!root.querySelector('[name="region"]:checked');
      render();
    });
    root.querySelectorAll('[data-reset-filters]').forEach(b=>b.addEventListener('click',reset));
    document.getElementById('calculator-toggle')?.addEventListener('click',e=>{
      if (supplierView) return;
      planning=!planning;document.body.toggleAttribute('data-planning',planning);
      document.getElementById('purchase-planner').hidden=!planning;e.currentTarget.setAttribute('aria-expanded',String(planning));
      document.querySelectorAll('[data-planning-only]').forEach(el=>{el.hidden=!planning;if(el.tagName==='OPTION')el.disabled=!planning;});
      if(!planning&&root.querySelector('#sort')?.value==='total')root.querySelector('#sort').value='featured';
      render();
    });
    document.getElementById('clear-compare')?.addEventListener('click',()=>{selected.clear();root.querySelectorAll('[data-compare-card]').forEach(i=>{i.checked=false;});compare();});
    syncPriceRange();render();
  }
  const boundForms = new WeakSet();
  function bindPurchaseForms() {
  document.querySelectorAll('[data-purchase-form]').forEach(form=>{
    if (boundForms.has(form)) return;
    boundForms.add(form);
    if (supplierView) return;
    function update(){
      const f=read(form);f.pickup=!!form.querySelector('[value="pickup"]');f.delivery=!!form.querySelector('[value="delivery"]');
      const quantity=Number(form.elements.quantity.value),delivery=form.querySelector('[value="delivery"]');
      if(delivery){delivery.disabled=quantity<f.deliveryMinimum;if(delivery.disabled&&delivery.checked){delivery.checked=false;const pickup=form.querySelector('[value="pickup"]');if(pickup)pickup.checked=true;}}
      const chosen=form.querySelector('[name="fulfilment"]:checked')?.value;
      const q=P.quote(f,quantity,chosen);form.querySelector('[type="submit"]').disabled=!q.ok;
      form.querySelector('[data-quote-box]').hidden=!q.ok;const error=form.querySelector('[data-quote-error]');error.hidden=q.ok;error.textContent=q.ok?'':q.error;
      if(q.ok){form.querySelector('[data-quote-subtotal]').textContent=P.euro(q.subtotal);form.querySelector('[data-quote-shipping]').textContent=P.euro(q.shipping);form.querySelector('[data-quote-total]').textContent=P.euro(q.total);}
    }
    form.addEventListener('input',update);form.addEventListener('change',update);
    form.querySelectorAll('[data-quantity-adjust]').forEach(b=>b.addEventListener('click',()=>{const f=read(form),input=form.elements.quantity;const max=f.min+Math.floor((f.stock-f.min)/f.step+1e-9)*f.step;input.value=Math.max(f.min,Math.min(max,Math.round((Number(input.value)+Number(b.dataset.quantityAdjust)*f.step)*100)/100));update();}));
    update();
  });
  }
  document.addEventListener('stoffwende:listings-updated',()=>{
    if (root) {
      cards=[...root.querySelectorAll('[data-fabric-card]')];selected.clear();
      syncPriceRange();render();
    }
    bindPurchaseForms();
  });
  bindPurchaseForms();
})();
