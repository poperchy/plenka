const $ = id => document.getElementById(id);
let films=[], filter='Все', editing=null, busy=false;
const urls=new Map();
const detail=$('detail');
const deleteButton=$('deleteFilm');
const filmActions=[detail.querySelector('.x'),$('save'),deleteButton].filter(Boolean);
const database=new Promise((resolve,reject)=>{
  const req=indexedDB.open('kinopolka',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('films',{keyPath:'id'});
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
});
async function writeLocalFilms(write){
  const db=await database;
  await new Promise((resolve,reject)=>{
    const tx=db.transaction('films','readwrite');
    tx.oncomplete=resolve;
    tx.onabort=()=>reject(tx.error);
    write(tx.objectStore('films'));
  });
}
async function persist(film,{existing=false}={}){
  if(accountUser)return saveCloudFilm(film,{existing});
  return writeLocalFilms(store=>{
    if(!existing){
      store.put(film);
      return;
    }
    const lookup=store.getKey(film.id);
    lookup.onsuccess=()=>{
      if(lookup.result===undefined)store.transaction.abort();
      else store.put(film);
    };
  });
}
function picture(f){
  if(f.cloudImage)return f.cloudImage;
  if(f.img)return f.img;
  if(!f.file)return '';
  if(!urls.has(f.id))urls.set(f.id,URL.createObjectURL(f.file));
  return urls.get(f.id);
}
function node(tag,cls,text){
  const el=document.createElement(tag);el.className=cls;if(text)el.textContent=text;return el;
}
function matches(f,key){
  return key==='Все'||(key==='Посмотрел'?f.seen:!f.seen);
}
function render(){
  $('tabs').replaceChildren();
  for(const name of ['Все','Хочу посмотреть','Посмотрел']){
    const b=node('button',filter===name?'on':'',name);
    b.setAttribute('aria-pressed',filter===name);
    b.append(node('small','',String(films.filter(f=>matches(f,name)).length)));
    b.onclick=()=>{filter=name;render()};$('tabs').append(b);
  }
  const grid=$('cards');grid.replaceChildren();
  const q=$('search').value.trim().toLocaleLowerCase();
  const list=films.filter(f=>matches(f,filter)&&(f.title||'Без названия').toLocaleLowerCase().includes(q));
  for(const f of list){
    const b=node('button','card'), top=node('div','thumb'),im=node('img','');
    const src=picture(f);
    if(src)im.src=src;
    im.alt='';top.append(im,node('span','badge',f.seen?'ПОСМОТРЕЛ':f.pending?'ПРОВЕРИТЬ':'В СПИСКЕ'));
    const body=node('div','cardbody');body.append(node('strong','',f.title||'Без названия'),node('div','meta',f.meta||(f.pending?'Проверить название':f.seen?'Уже посмотрел':'Хочу посмотреть')));
    b.append(top,body);b.onclick=()=>openFilm(f);grid.append(b);
  }
  if(!list.length){
    const message=q?'По этому названию ничего нет.':
      films.length?'Здесь пока нет фильмов.':'Коллекция пуста. Загрузи скриншоты, чтобы добавить фильмы.';
    grid.append(node('p','empty',message));
  }
}
function openFilm(f){
  editing=f;
  const shot=$('shot'), src=picture(f);
  shot.hidden=!src;
  if(src)shot.src=src;
  else shot.removeAttribute('src');
  $('titleField').value=f.title||'';$('seen').checked=!!f.seen;$('raw').textContent=f.text||'';
  $('recognized').hidden=!f.text;$('recognized').open=false;
  $('note').textContent=f.pending?'Проверь подсказку или введи название вручную.':'';
  detail.showModal();
}
function setFilmActionsDisabled(disabled){
  for(const button of filmActions)button.disabled=disabled;
}
detail.addEventListener('cancel',event=>{
  if($('save').disabled)event.preventDefault();
});
$('save').onclick=async()=>{
  const title=$('titleField').value.trim();
  if(!title){$('titleField').focus();$('note').textContent='Введи название фильма.';return;}
  const f={...editing,title,seen:$('seen').checked,pending:false};
  setFilmActionsDisabled(true);
  try{
    await persist(f,{existing:true});
    films=films.map(item=>item.id===f.id?f:item);
    detail.close();
    render();
  }catch{
    $('note').textContent='Не удалось сохранить. Обнови страницу и попробуй ещё раз.';
  }finally{
    setFilmActionsDisabled(false);
  }
};
deleteButton?.addEventListener('click',async()=>{
  if(!confirm('Удалить фильм из коллекции?'))return;
  const film=editing;
  setFilmActionsDisabled(true);
  try{
    if(accountUser)await deleteCloudFilm(film);
    else await writeLocalFilms(store=>store.delete(film.id));
    const url=urls.get(film.id);
    if(url){
      URL.revokeObjectURL(url);
      urls.delete(film.id);
    }
    films=films.filter(item=>item.id!==film.id);
    detail.close();
    render();
  }catch{
    $('note').textContent='Не удалось удалить фильм. Попробуй ещё раз.';
  }finally{
    setFilmActionsDisabled(false);
  }
});
function guess(text){
  const cue=text.match(/(?:название(?: фильма)?|фильм|movie|title)\s*[:—–-]\s*([^\n]{2,90})/iu);
  const quoted=text.match(/[«“"]([^»”"\n]{2,75})[»”"]/u);
  const year=text.match(/^\s*([^\n]{2,70}?)\s*[([](?:19|20)\d{2}[)\]]/mu);
  return (cue?.[1]||quoted?.[1]||year?.[1]||'').replace(/^[«“"]|[»”"]$/g,'').trim();
}
async function importFiles(files){
  if(busy)return;
  const images=[...files].filter(f=>f.type.startsWith('image/'));
  if(!images.length){$('status').textContent='Выбери изображения JPG, PNG или WebP.';return}
  busy=true;document.querySelectorAll('[data-upload]').forEach(b=>b.disabled=true);
  let worker, saved=0,failed=0,ocrFailed=0;
  try{
    $('status').textContent='Готовлю распознавание русского и английского текста…';
    try{
      const path=new URL('ocr/',location.href).href;
      worker=await Tesseract.createWorker('rus+eng',1,{workerPath:path+'worker.min.js',corePath:path+'tesseract-core-lstm.js',langPath:path,workerBlobURL:false});
      await worker.setParameters({tessedit_pageseg_mode:'11'});
    }catch{worker=null}
    filter='Все';$('search').value='';
    for(const [i,file] of images.entries()){
      $('status').textContent='Обработка кадра '+(i+1)+' из '+images.length+'…';
      let text='';
      if(worker){try{text=(await worker.recognize(file)).data.text}catch{ocrFailed++}}else ocrFailed++;
      const f={id:crypto.randomUUID(),file,title:guess(text),text,created:Date.now(),seen:false,pending:true};
      try{await persist(f);films.unshift(f);saved++;render()}catch{failed++}
    }
  }finally{
    if(worker)await worker.terminate();
    busy=false;document.querySelectorAll('[data-upload]').forEach(b=>b.disabled=false);$('files').value='';
    $('status').textContent='Сохранено: '+saved+'. '+(saved?'Открой карточку, чтобы проверить название. ':'')+(ocrFailed?'Не удалось прочитать текст на части кадров. ':'')+(failed?'Не удалось сохранить: '+failed+'. Проверь свободное место.':'');
  }
}
document.querySelectorAll('[data-upload]').forEach(b=>b.onclick=()=>$('files').click());
$('files').onchange=e=>importFiles(e.target.files);
document.ondragover=e=>e.preventDefault();document.ondrop=e=>{e.preventDefault();if(e.dataTransfer.files.length)importFiles(e.dataTransfer.files)};
$('search').oninput=render;
async function startCollection(){
  try{
    await initAccount();
    if(accountUser){
      films=await loadCloudFilms();
    }else{
      const db=await database;
      films=await new Promise((resolve,reject)=>{
        const req=db.transaction('films').objectStore('films').getAll();
        req.onsuccess=()=>resolve(req.result.sort((a,b)=>b.created-a.created));req.onerror=()=>reject(req.error);
      });
    }
    render();
    document.querySelectorAll('[data-upload]').forEach(b=>b.disabled=false);
  }catch{ $('status').textContent='Не удалось открыть коллекцию. Проверь подключение и обнови страницу.'; }
}
document.querySelectorAll('[data-upload]').forEach(b=>b.disabled=true);
startCollection();
