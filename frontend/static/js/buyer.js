/* Buyer account and checkout controls. No requests, card details or persistent storage.
   Optional backend callbacks are registered with StoffwendeBuyerUI.configure(). */
(() => {
  'use strict';
  const names=['name','street','postcode','city','country'];
  const methods={card:'Card',paypal:'PayPal',sepa:'SEPA direct debit'};
  const editors=[...document.querySelectorAll('[data-billing-editor]')];
  const snapshots=new WeakMap();
  const handlers={};
  const checkout=document.querySelector('[data-checkout-form]');
  const review=document.getElementById('checkout-review-dialog');
  const confirm=document.querySelector('[data-confirm-payment]');
  let pendingOrder=null,paymentBusy=false,paymentPending=false,completedBagId=null;
  function address(value={}) {return Object.fromEntries(names.map(name=>[name,String(value?.[name]??'').trim()]));}
  function readAddress(form) {return address(Object.fromEntries(names.map(name=>[name,form.elements.namedItem(name).value])));}
  function message(element,text,error=false) {if(!element)return;element.textContent=text;element.classList.toggle('error',error);element.hidden=!text;}
  function mode(form,editing) {
    form.dataset.editing=String(editing);
    form.querySelectorAll('[data-billing-input]').forEach(input=>{input.readOnly=!editing;});
    form.querySelector('[data-billing-edit]').hidden=editing;
    form.querySelector('[data-billing-actions]').hidden=!editing;
    form.querySelector('[data-billing-mode]').textContent=editing?'Editing billing address':'View only';
  }
  function billingBusy(form,busy) {
    form.setAttribute('aria-busy',String(busy));
    form.querySelectorAll('button').forEach(button=>{button.disabled=busy;});
    form.querySelectorAll('[data-billing-input]').forEach(input=>{input.readOnly=busy||form.dataset.editing!=='true';});
  }
  function setBillingAddress(value) {
    const saved=address(value);
    editors.forEach(form=>{
      names.forEach(name=>{form.elements.namedItem(name).value=saved[name];});
      snapshots.set(form,{...saved});mode(form,false);
      message(form.querySelector('[data-billing-status]'),'');
    });
  }
  function paymentType(value) {const type=typeof value==='string'?value:value?.type||(value?.last4?'card':null);return Object.hasOwn(methods,type)?type:null;}
  function setPaymentMethod(value) {
    const type=paymentType(value);
    document.querySelectorAll('[name="payment_method"]').forEach(input=>{input.checked=input.value===type;});
    document.querySelectorAll('[data-payment-summary]').forEach(summary=>{
      summary.textContent=type?(type==='card'&&value?.last4?`${value.brand||'Card'} ending in ${value.last4}`:`Preferred payment method: ${methods[type]}`):'No payment method saved.';
    });
  }
  async function saveBilling(form) {
    if(form.getAttribute('aria-busy')==='true'||form.dataset.editing!=='true')return;
    if(!form.reportValidity())return;
    const submitted=readAddress(form),status=form.querySelector('[data-billing-status]');
    if(names.some(name=>!submitted[name])){message(status,'Complete every billing address field.',true);return;}
    billingBusy(form,true);message(status,'Saving address…');
    try {
      const saved=handlers.saveBillingAddress?address(await handlers.saveBillingAddress({...submitted})||submitted):submitted;
      if(names.some(name=>!saved[name]))throw new Error('The saved address is incomplete. Please try again.');
      setBillingAddress(saved);
      document.dispatchEvent(new CustomEvent('stoffwende:billing-updated',{detail:{address:saved}}));
      message(status,handlers.saveBillingAddress?'Billing address saved.':'Billing address updated for this preview.');
      billingBusy(form,false);form.querySelector('[data-billing-edit]').focus();
    } catch(error) {mode(form,true);message(status,error.message||'The address could not be saved. Try again.',true);}
    finally {billingBusy(form,false);}
  }
  editors.forEach(form=>{
    snapshots.set(form,readAddress(form));mode(form,false);
    form.querySelector('[data-billing-edit]').addEventListener('click',()=>{
      snapshots.set(form,readAddress(form));mode(form,true);message(form.querySelector('[data-billing-status]'),'');form.querySelector('[data-billing-input]').focus();
    });
    form.querySelector('[data-billing-cancel]').addEventListener('click',()=>{
      const saved=snapshots.get(form);names.forEach(name=>{form.elements.namedItem(name).value=saved[name];});
      mode(form,false);message(form.querySelector('[data-billing-status]'),'Changes cancelled.');form.querySelector('[data-billing-edit]').focus();
    });
    form.addEventListener('submit',event=>{event.preventDefault();saveBilling(form);});
  });
  document.querySelector('[data-payment-preference-form]')?.addEventListener('submit',async event=>{
    event.preventDefault();const form=event.currentTarget;if(form.getAttribute('aria-busy')==='true'||!form.reportValidity())return;
    const type=form.querySelector('[name="payment_method"]:checked')?.value;if(!type)return;
    const button=form.querySelector('[type="submit"]'),status=form.querySelector('[data-payment-status]');
    button.disabled=true;form.setAttribute('aria-busy','true');message(status,'Saving preference…');
    try {
      const saved=handlers.savePaymentMethod?await handlers.savePaymentMethod({type})||{type}:{type};
      if(!paymentType(saved))throw new Error('Choose an available payment method.');
      setPaymentMethod(saved);document.dispatchEvent(new CustomEvent('stoffwende:payment-method-updated',{detail:{paymentMethod:saved}}));
      message(status,handlers.savePaymentMethod?'Payment preference saved.':'Payment preference updated for this preview.');
    } catch(error) {message(status,error.message||'The preference could not be saved. Try again.',true);}
    finally {button.disabled=false;form.setAttribute('aria-busy','false');}
  });
  function showSuccess(result,preview=false) {
    if(result?.status!=='succeeded')return false;
    const modal=document.getElementById('payment-success-dialog');if(!modal)return false;
    modal.querySelector('[data-success-eyebrow]').textContent=preview?'FRONTEND PREVIEW':'PAYMENT CONFIRMATION';
    modal.querySelector('[data-success-message]').textContent=preview?'This is a preview of the payment confirmation. No payment was taken and no order was placed.':'Your payment has been confirmed. You can view the order and its progress in My orders.';
    const order=modal.querySelector('[data-success-order]');order.hidden=preview||!result.orderNumber;order.textContent=order.hidden?'':`Order ${result.orderNumber}`;
    if(!preview&&pendingOrder)completedBagId=pendingOrder.bagId;
    window.StoffwendeUI.openDialog(modal.id,checkout?.querySelector('[type="submit"]'));
    return true;
  }
  function syncBackendMode() {
    const live=typeof handlers.submitPayment==='function';
    document.querySelectorAll('[data-checkout-preview-note],[data-review-preview-note]').forEach(note=>{note.hidden=live;});
    if(confirm)confirm.textContent=live?'Pay & place order':'Preview payment success';
  }
  checkout?.addEventListener('submit',event=>{
    event.preventDefault();if(checkout.hidden||paymentBusy||paymentPending||!checkout.reportValidity())return;
    const error=checkout.querySelector('[data-checkout-error]'),editor=document.querySelector('[data-billing-editor="checkout"]');
    if(editor.dataset.editing==='true'){message(error,'Save or cancel your billing address changes before continuing.',true);editor.querySelector('[data-billing-save]').focus();return;}
    const billing=readAddress(editor);
    if(names.some(name=>!billing[name])){message(error,'Add your billing address before continuing.',true);editor.querySelector('[data-billing-edit]').click();return;}
    const bagId=checkout.elements.namedItem('bag_id').value;
    if(handlers.submitPayment&&!bagId){message(error,'Your bag could not be identified. Reload it before continuing.',true);return;}
    if(completedBagId&&completedBagId===bagId){message(error,'Payment for this bag has already been confirmed. View your order in My orders.',true);return;}
    pendingOrder={bagId,email:checkout.elements.namedItem('email').value.trim(),billingAddress:billing,paymentMethod:checkout.querySelector('[name="payment_method"]:checked').value,notes:checkout.elements.namedItem('notes').value.trim()};
    message(error,'');message(review.querySelector('[data-payment-error]'),'');
    review.querySelector('[data-review-address]').textContent=[billing.name,billing.street,`${billing.postcode} ${billing.city}`,billing.country].join('\n');
    review.querySelector('[data-review-method]').textContent=methods[pendingOrder.paymentMethod];review.querySelector('[data-review-email]').textContent=pendingOrder.email;
    review.querySelector('[data-review-total]').textContent=document.querySelector('[data-bag-amount="total"]').textContent;
    syncBackendMode();window.StoffwendeUI.openDialog(review.id,checkout.querySelector('[type="submit"]'));
  });
  confirm?.addEventListener('click',async()=>{
    if(!pendingOrder||paymentBusy||paymentPending)return;
    paymentBusy=true;confirm.disabled=true;review.setAttribute('aria-busy','true');
    const closers=[...review.querySelectorAll('[data-close-dialog]')];closers.forEach(button=>{button.disabled=true;});
    try {
      if(!handlers.submitPayment){showSuccess({status:'succeeded'},true);return;}
      const result=await handlers.submitPayment({...pendingOrder,billingAddress:{...pendingOrder.billingAddress}});
      if(result?.status==='pending'){paymentPending=true;throw new Error('Your payment is pending. Check its status before trying again.');}
      if(!showSuccess(result))throw new Error(result?.message||'Payment was not completed. Please try again.');
    } catch(error) {message(review.querySelector('[data-payment-error]'),error.message||'Payment could not be completed. Please try again.',true);}
    finally {paymentBusy=false;confirm.disabled=paymentPending;review.setAttribute('aria-busy','false');closers.forEach(button=>{button.disabled=false;});}
  });
  review?.addEventListener('cancel',event=>{if(paymentBusy)event.preventDefault();});
  window.StoffwendeBuyerUI=Object.freeze({
    configure(options={}) {
      for(const key of ['saveBillingAddress','savePaymentMethod','submitPayment'])if(Object.hasOwn(options,key)){
        if(options[key]!==null&&typeof options[key]!=='function')throw new TypeError(`${key} must be a function or null.`);
        handlers[key]=options[key];
      }
      syncBackendMode();
    },
    setBillingAddress,setPaymentMethod,
    setAccount(account) {setBillingAddress(account?.billingAddress);setPaymentMethod(account?.paymentMethod);},
    confirmPayment(result) {return showSuccess(result);}
  });
  syncBackendMode();
})();
