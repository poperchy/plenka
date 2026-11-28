const config=window.KINOPOLKA_CONFIG;
const accountClient=config.url&&config.publishableKey?supabase.createClient(config.url,config.publishableKey):null;
let accountUser=null;
async function initAccount(){
  if(accountClient){
    const {data,error}=await accountClient.auth.getSession();
    if(error)throw error;
    accountUser=data.session?.user||null;
    accountClient.auth.onAuthStateChange((event,session)=>{
      if((session?.user?.id||null)!==(accountUser?.id||null))location.reload();
    });
  }
  const button=$('accountBtn');
  button.textContent=accountUser?'Мой кабинет':'Войти';
  button.disabled=false;
  button.onclick=()=>{
    $('mailForm').hidden=!!accountUser||!accountClient;
    $('logout').hidden=!accountUser;
    $('accountInfo').textContent=accountUser?accountUser.email+' · Личная коллекция доступна на твоих устройствах.':
      accountClient?'Пришлём ссылку на почту. После входа скриншоты будут сохраняться в твою личную коллекцию.':'Регистрация станет доступна после подключения Supabase владельцем сайта. Сейчас доступна коллекция на этом устройстве.';
    $('accountBox').showModal();
  };
  $('mailForm').onsubmit=async e=>{
    e.preventDefault();
    const form=e.currentTarget,signup=e.submitter?.value==='signup';
    const buttons=form.querySelectorAll('button');
    buttons.forEach(b=>b.disabled=true);
    try{
      const {error}=await accountClient.auth.signInWithOtp({email:$('email').value.trim(),
        options:{shouldCreateUser:signup,emailRedirectTo:location.origin+location.pathname}});
      if(error)throw error;
      $('accountInfo').textContent='Проверь почту и открой ссылку для входа в этом браузере.';
    }catch{$('accountInfo').textContent='Не удалось отправить письмо. Проверь адрес. Если ты здесь впервые, выбери «Регистрация». При повторной отправке подожди минуту.'}
    finally{buttons.forEach(b=>b.disabled=false)}
  };
  $('logout').onclick=async()=>{
    const {error}=await accountClient.auth.signOut({scope:'local'});
    if(error)$('accountInfo').textContent='Не удалось выйти. Попробуй ещё раз.';
  };
}
async function saveCloudFilm(f,{existing=false}={}){
  const owner=accountUser.id;
  const table=accountClient.from('kinopolka_films');
  if(existing){
    const {data,error}=await table.update({title:f.title,seen:f.seen,pending:f.pending})
      .eq('owner_id',owner).eq('id',f.id).select('id').maybeSingle();
    if(error)throw error;
    if(!data)throw new Error('Film no longer exists');
    return;
  }
  if(f.file&&!f.uploaded){
    const {error}=await accountClient.storage.from('kinopolka')
      .upload(owner+'/'+f.id,f.file,{contentType:f.file.type});
    if(error)throw error;
    f.uploaded=true;
  }
  const {error}=await table.upsert({
    id:f.id,owner_id:owner,title:f.title,recognized_text:f.text||'',seen:f.seen,
    pending:f.pending,created:f.created,example_image:f.img||null
  });
  if(error)throw error;
}
async function deleteCloudFilm(f){
  const owner=accountUser.id;
  if(!f.img){
    const {error}=await accountClient.storage.from('kinopolka').remove([owner+'/'+f.id]);
    if(error)throw error;
  }
  const {error}=await accountClient.from('kinopolka_films').delete().eq('owner_id',owner).eq('id',f.id);
  if(error)throw error;
}
async function loadCloudFilms(){
  const result=[],bucket=accountClient.storage.from('kinopolka');
  for(let offset=0;;offset+=100){
    const {data,error}=await accountClient.from('kinopolka_films').select('*').eq('owner_id',accountUser.id)
      .order('created',{ascending:false}).order('id').range(offset,offset+99);
    if(error)throw error;
    const paths=data.filter(row=>!row.example_image).map(row=>accountUser.id+'/'+row.id);
    const signed=paths.length?await bucket.createSignedUrls(paths,3600):{data:[]};
    if(signed.error)throw signed.error;
    const images=new Map(signed.data.map(x=>[x.path,x.signedUrl]));
    for(const row of data)result.push({id:row.id,title:row.title,text:row.recognized_text,seen:row.seen,pending:row.pending,
      created:row.created,img:row.example_image,uploaded:true,cloudImage:images.get(accountUser.id+'/'+row.id)});
    if(data.length<100)return result;
  }
}
