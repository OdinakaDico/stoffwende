/* Supplier account view/edit controls. */
(() => {
  'use strict';
  const editors=[...document.querySelectorAll('[data-settings-editor]')];
  const snapshots=new WeakMap(),handlers={},localPictures=new Set();
  const businessFields={company:'name',city:'city',bio:'bio',website:'website',inquiry_email:'inquiryEmail',phone:'phone'};
  const addressFields=['name','street','postcode','city','country'];
  let businessData={},accountData={};
  const plain=value=>value==null?'':String(value);
  function status(form,text,error=false) {const element=form.querySelector('[data-settings-status]');element.textContent=text;element.hidden=!text;element.classList.toggle('error',error);}
  function values(form) {return Object.fromEntries([...form.querySelectorAll('input:not([type="file"]),textarea')].map(field=>[field.name,field.value]));}
  function fill(form,data) {for(const [name,value] of Object.entries(data)){const input=form.elements.namedItem(name);if(input)input.value=plain(value);}}
  function clearPicture(form) {
    const input=form.querySelector('input[type="file"]');if(!input)return;
    input.value='';input.dispatchEvent(new Event('change',{bubbles:true}));
    const preview=document.getElementById(input.dataset.previewId);if(preview){preview.hidden=true;preview.removeAttribute('src');}
  }
  function mode(form,editing) {
    form.dataset.editing=String(editing);
    form.querySelectorAll('input:not([type="file"]),textarea').forEach(field=>{field.readOnly=!editing;});
    form.querySelectorAll('input[type="file"]').forEach(field=>{field.disabled=!editing;});
    form.querySelectorAll('[data-picture-editing]').forEach(element=>{element.hidden=!editing;});
    form.querySelector('[data-settings-mode]').textContent=editing?'Editing':'View only';
    form.querySelector('[data-settings-edit]').hidden=editing;
    form.querySelector('[data-settings-actions]').hidden=!editing;
  }
  function busy(form,value) {
    form.setAttribute('aria-busy',String(value));form.querySelectorAll('button').forEach(button=>{button.disabled=value;});
    form.querySelectorAll('input:not([type="file"]),textarea').forEach(field=>{field.readOnly=value||form.dataset.editing!=='true';});
    form.querySelectorAll('input[type="file"]').forEach(field=>{field.disabled=value||form.dataset.editing!=='true';});
  }
  function sync(kind,data) {
    editors.filter(form=>form.dataset.settingsEditor===kind).forEach(form=>{fill(form,data);snapshots.set(form,values(form));mode(form,false);status(form,'');});
  }
  function setAccount(account) {accountData={...(account||{})};sync('billing',Object.fromEntries(addressFields.map(name=>[name,plain(account?.billingAddress?.[name])])));}
  function setBusiness(business) {
    businessData={...(business||{})};sync('business',Object.fromEntries(Object.entries(businessFields).map(([field,key])=>[field,plain(business?.[key])])));
    editors.filter(form=>form.dataset.settingsEditor==='picture').forEach(form=>{
      clearPicture(form);mode(form,false);status(form,'');
      // Only blob URLs made by this editor may be used for the temporary picture preview.
      if(localPictures.has(businessData.pictureUrl)){
        const avatar=form.querySelector('[data-business-avatar]'),image=document.createElement('img');image.src=businessData.pictureUrl;image.alt='';image.className='profile-photo';avatar.replaceChildren(image);
      }
    });
  }
  async function save(form) {
    if(form.dataset.editing!=='true'||form.getAttribute('aria-busy')==='true'||!form.reportValidity())return;
    const kind=form.dataset.settingsEditor,input=values(form),isBusiness=kind==='business';
    if((isBusiness&&(!input.company.trim()||!input.city.trim()))||(kind==='billing'&&addressFields.some(name=>!input[name].trim()))){status(form,'Complete the required fields before saving.',true);return;}
    const file=kind==='picture'?form.querySelector('input[type="file"]').files[0]:null;
    if(kind==='picture'&&(!file||!['image/png','image/jpeg','image/webp'].includes(file.type))){status(form,'Choose a PNG, JPEG or WebP picture.',true);return;}
    busy(form,true);status(form,'Saving…');
    try {
      let connected=false;
      if(isBusiness){
        const submitted={...businessData,...Object.fromEntries(Object.entries(businessFields).map(([field,key])=>[key,input[field].trim()]))};
        connected=typeof handlers.saveBusiness==='function';const saved=connected?await handlers.saveBusiness(submitted)||submitted:submitted;
        if(!plain(saved.name).trim()||!plain(saved.city).trim())throw new Error('The saved business information is incomplete.');
        window.StoffwendePageData.render({business:saved});
      }else if(kind==='billing'){
        const submitted=Object.fromEntries(addressFields.map(name=>[name,input[name].trim()]));
        connected=typeof handlers.saveBillingAddress==='function';const saved=connected?await handlers.saveBillingAddress(submitted)||submitted:submitted;
        if(addressFields.some(name=>!plain(saved[name]).trim()))throw new Error('The saved address is incomplete.');
        setAccount({...accountData,billingAddress:saved});
        document.dispatchEvent(new CustomEvent('stoffwende:billing-updated',{detail:{address:saved}}));
      }else{
        connected=typeof handlers.saveProfilePicture==='function';let pictureUrl;
        if(connected){const result=await handlers.saveProfilePicture({file,businessId:businessData.id});pictureUrl=result?.pictureUrl;const url=new URL(pictureUrl||'',location.href);if(!pictureUrl||!['http:','https:'].includes(url.protocol))throw new Error('The saved profile picture URL was not returned. Please try again.');}
        else{pictureUrl=URL.createObjectURL(file);localPictures.add(pictureUrl);}
        const previous=businessData.pictureUrl;window.StoffwendePageData.render({business:{...businessData,pictureUrl}});
        if(previous!==pictureUrl&&localPictures.has(previous)){URL.revokeObjectURL(previous);localPictures.delete(previous);}
      }
      mode(form,false);status(form,connected?'Changes saved.':'Changes applied for this preview.');busy(form,false);form.querySelector('[data-settings-edit]').focus();
    }catch(error){mode(form,true);status(form,error.message||'Changes could not be saved. Try again.',true);}
    finally{busy(form,false);}
  }
  async function saveToAccount(path, payload) {
    const response = await fetch('/api/suppliers/me/' + path, {
      method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(typeof data.detail === 'string' ? data.detail : 'Please check the profile fields and try again.');
    }
    return data;
  }
  handlers.saveBusiness = business => saveToAccount('profile', {
    company: business.name, city: business.city, bio: business.bio, website: business.website || null,
    inquiry_email: business.inquiryEmail || null, phone: business.phone, revision: business.revision
  });
  handlers.saveProfilePicture = async ({file}) => {
    if (file.size > 3 * 1024 * 1024) throw new Error('Choose a picture up to 3 MB.');
    const photo = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(new Error('Could not read the selected picture.'));
      reader.readAsDataURL(file);
    });
    return saveToAccount('picture', {photo});
  };
  editors.forEach(form=>{
    snapshots.set(form,values(form));mode(form,false);
    form.querySelector('[data-settings-edit]').addEventListener('click',()=>{
      snapshots.set(form,values(form));mode(form,true);status(form,'');form.querySelector('input:not([disabled]),textarea')?.focus();
    });
    form.querySelector('[data-settings-cancel]').addEventListener('click',()=>{
      fill(form,snapshots.get(form));clearPicture(form);mode(form,false);status(form,'Changes cancelled.');form.querySelector('[data-settings-edit]').focus();
    });
    form.addEventListener('submit',event=>{event.preventDefault();save(form);});
  });
  window.addEventListener('pagehide',()=>{localPictures.forEach(url=>URL.revokeObjectURL(url));});
  window.StoffwendeSupplierUI=Object.freeze({
    setAccount,setBusiness,
    configure(options={}) {
      for(const key of ['saveBusiness','saveBillingAddress','saveProfilePicture'])if(Object.hasOwn(options,key)){
        if(options[key]!==null&&typeof options[key]!=='function')throw new TypeError(`${key} must be a function or null.`);handlers[key]=options[key];
      }
    }
  });
})();
