/**
 * El favorito «Aplicar en Dropi» (22 oct 2026, reemplaza a «Conectar Dropi»): Dropi responde 403 a las llamadas que salen de un
 * servidor (Vercel), así que los cambios se hacen desde la pestaña de Dropi, con su propia sesión, que nunca sale de ella.
 *
 * Se pulsa con Dropi abierto en la cuenta de proveedor de ECOMFIVE: abre `/publicaciones-dropi/aplicar-dropi` en una ventana, que le
 * manda (por `postMessage`) los cambios pendientes; el favorito los aplica uno por uno con el mismo guardado de la pantalla de Dropi
 * (`ARMAR_JS`, igual a `armarGuardadoProducto`: lo comprueba la prueba), vuelve a leer cada producto para confirmar y le devuelve los
 * resultados a la ventana, que los guarda. Solo acepta mensajes de la plataforma (su origen y su ventana). El código va completo en
 * el favorito.
 *
 * Un cambio de tipo «republicar» (23 oct 2026, migración 0145) crea el producto de nuevo (`republicar`, con `REPUBLICAR_JS`): lo
 * crea (salvo que un intento anterior ya lo haya creado: `c.nuevo`), le sube las fotos que le falten, le pone el stock del viejo si
 * Dropi no lo tomó al crearlo, le saca el stock al viejo, lo archiva y comprueba. Devuelve el ID nuevo aunque falle un paso después.
 *
 * Un cambio de tipo «apagar» (23 oct 2026, migración 0148; `apagar`, con `APAGAR_JS`) hace lo que Nicole a mano: saca todo el stock
 * (concepto «stock»), con `quitarPrivados` quita la privatización, comprueba que quedó en cero e intenta archivar. Si Dropi no deja
 * archivar (órdenes pendientes) devuelve `ok: true, archivado: false`: queda pendiente y el próximo «Aplicar en Dropi» solo repite el archivado.
 * Con `datos` («Quitar privatización», 30 oct 2026) es el apagado de un privado que, antes de archivarlo, le devuelve sus unidades al público.
 *
 * Un cambio de tipo «privatizar» (26 oct 2026, migración 0155; `privatizar`, con `PRIVATIZAR_JS`) deja un producto a un solo dropshipper: comprueba
 * su correo en Dropi, crea el producto privado (copia del público), le pone fotos, garantías y stock, se lo asigna en «Productos privados» y le
 * saca esas unidades al público. Devuelve el ID nuevo aunque falle un paso después, y si ya le sacó el stock al público (`salida`).
 *
 * Un cambio de tipo «reserva» (8 nov 2026, migración 0254; `reservar`, con `RESERVA_JS`) deja a un correo con unas unidades reservadas en el producto (0 = la quita):
 * si el correo es nuevo comprueba que sea de un dropshipper, guarda solo las reservas, relee y avisa si Dropi cambió el stock al tocarla.
 *
 * Un cambio de tipo «stock» (28 oct 2026, migración 0173; `stock`, con `STOCK_JS`; con variaciones `stockV`, 5 nov 2026) deja una bodega de ECOMFIVE con las unidades pedidas: lee el stock de
 * Dropi en ese momento, hace la entrada o la salida que falte y lo vuelve a leer para comprobar. Si ya tiene esas unidades, no guarda nada.
 */

import { APAGAR_JS } from "./apagar-dropi";
import { CREAR_JS } from "./crear-dropi";
import { PRIVATIZAR_JS } from "./privatizar-dropi";
import { PRIVATIZAR_VARIABLE_JS } from "./privatizar-variable";
import { CLAVE_FOTO_JS, REPUBLICAR_JS } from "./republicar-dropi";
import { RESERVA_JS } from "./reservas-dropi";
import { STOCK_JS } from "./stock-dropi";

/**
 * Copiar al producto nuevo `id` (`n`, ya leído) las fotos y las garantías del viejo `o`, para «republicar» y «republicar (B280)». Deja en `faltan` las fotos que no
 * se pudieron subir (y en `fe` el motivo); un fallo de las garantías termina con `f(...)`.
 */
const FOTOS_GARANTIAS_JS = [
  "var fs=unicas(Array.isArray(c.fotos)&&c.fotos.length?c.fotos.map(function(x,j){return{url:x.url,nombre:x.nombre,main:j===0,alternas:[]}}):fotosDe(o)),faltan=[],fe='';for(var i=0;i<fs.length;i++)if(!tiene(n,fs[i].nombre)&&!(await subir(id,fs[i]))){faltan.push(String(fs[i].nombre));fe=porque()}",
  // Las garantías del viejo pasan al nuevo (25 oct 2026: el 11309 quedó sin ellas; en Dropi la casilla de cada garantía se marca solo
  // si el producto la tiene guardada). Solo si el nuevo todavía no tiene ninguna, así un reintento no las repite.
  // Dropi ya no acepta una garantía sin observaciones salvo «Orden diferente»: si la del viejo no tenía, va «Ninguna» (pedido de Alcides).
  "var gv=await pedir('/productwarranty/show','POST',{product_id:Number(c.producto)}),gn=await pedir('/productwarranty/show','POST',{product_id:id});",
  "var lv=gv.ok&&Array.isArray(gv.j&&gv.j.objects)?gv.j.objects:[],ln=gn.ok&&Array.isArray(gn.j&&gn.j.objects)?gn.j.objects:[];",
  "if(lv.length&&!ln.length){var gw=lv.filter(function(w){return w&&w.name}).map(function(w){return{name:w.name,time:w.time||w.type_time||'DIAS',quantity:Number(w.quantity_time!=null?w.quantity_time:w.quantity)||10,description:w.description&&w.description!=='NULL'&&String(w.description).trim()?w.description:(w.name==='Different order'?'':'Ninguna')}});",
  "var gc=await pedir('/productwarranty/create','POST',{id:id,warranties:gw});if(!gc.ok)return f('Se creó el '+id+', pero no se le pudieron poner las garantías: '+motivo(gc))}",
];

/** El armado del guardado de Dropi, en JavaScript simple para el favorito (el mismo de `armarGuardadoProducto`). */
export const ARMAR_JS = [
  // Los atributos y las variaciones de un producto con variaciones, como los manda la pantalla de Dropi (`atributosDeDropi` y `variacionesDeDropi`).
  "function atr(o){if(!Array.isArray(o.attributes)||!o.attributes.length)return null;return o.attributes.map(function(a){return{id:a.id!=null?a.id:null,product_id:a.product_id!=null?a.product_id:null,description:a.description!=null?a.description:'',isVariation:a.isVariation!=null?a.isVariation:false,deleted_at:a.deleted_at!=null?true:null,values:(Array.isArray(a.values)?a.values:[]).map(function(v){return{id:v.id!=null?v.id:null,value:v.value!=null?v.value:'',attribute_id:v.attribute_id!=null?v.attribute_id:null,attribute_name:v.attribute_name!=null?v.attribute_name:'',deleted_at:v.deleted_at!=null?true:null}})}})}",
  "function vars(o){return(Array.isArray(o.variations)?o.variations:[]).map(function(r){return{id:r.id!=null?r.id:null,sale_price:Number(r.sale_price),suggested_price:Number(r.suggested_price),product_id:r.product_id!=null?r.product_id:null,stock:r.stock,sku:r.sku,attribute_values:(Array.isArray(r.attribute_values)?r.attribute_values:[]).map(function(a){return{id:a.id!=null?a.id:null,value:a.value!=null?a.value:'',attribute_id:a.attribute_id!=null?a.attribute_id:null,attribute_name:a.attribute_name!=null?a.attribute_name:'',deleted_at:a.deleted_at!=null?a.deleted_at:null}}),deleted_at:r.deleted_at!=null?r.deleted_at:null}})}",
  "function armar(o,bp,c){",
  "var vr=o.type==='VARIABLE'&&c.variable===true;",
  "if(o.type!=='SIMPLE'&&!vr)return{error:'Tiene variaciones: cámbialo a mano en Dropi.'};",
  "var at=vr?atr(o):[];if(!at)return{error:'Dropi no devolvió los atributos (color, talla…) del producto con variaciones: no se puede guardar desde aquí, hazlo a mano en Dropi.'};",
  "if(c.nombre!==null&&(!c.nombre.trim()||c.nombre.length>40))return{error:'El nombre debe tener de 1 a 40 caracteres.'};",
  "var pr=c.precio==null?null:c.precio,su=c.precioSugerido==null?null:c.precioSugerido;",
  "if((pr!==null&&!(pr>0))||(su!==null&&!(su>0)))return{error:'El precio debe ser mayor que cero.'};",
  "var pf=pr!==null?pr:Number(o.sale_price),sf=su!==null?su:Number(o.suggested_price),sa=null;",
  "if(pr!==null&&su===null&&sf>0&&sf<pf){var an=Number(o.sale_price),pp=an>0?Math.max(1,sf/an):1;sa=Math.round(pf*pp*100)/100;sf=sa}",
  "if((pr!==null||su!==null)&&sf>0&&sf<pf)return{error:'El precio sugerido ($'+sf.toFixed(2)+') quedaría menor que el precio ($'+pf.toFixed(2)+').'};",
  "if(c.nombreGuia!==null&&c.nombreGuia.length>40)return{error:'El nombre de la guía admite 40 caracteres.'};",
  "var ds=c.descripcion==null?null:c.descripcion;",
  "if(ds!==null&&ds.replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/\\s+/g,' ').trim().length<200)return{error:'La descripción necesita al menos 200 caracteres.'};",
  "function num(v){return v===null||v===undefined||v===''?v:Number(v)}",
  "var b=(Array.isArray(o.warehouse_product)?o.warehouse_product:[]).map(function(w){var x=w.warehouse||{};return{warehouse_id:w.warehouse_id,fullName:(x.name!=null?x.name:'')+'('+(x.address!=null?x.address:'')+')',stock:w.stock,city:x.city,warehouse_white_brand:!!x.warehouse_white_brand}});",
  "bp.forEach(function(p){if(!b.some(function(x){return Number(x.warehouse_id)===Number(p.id)}))b.push({fullName:p.name+'('+p.address+')',warehouse_id:p.id,warehouse_white_brand:!!p.warehouse_white_brand})});",
  // El precio nuevo también va a cada variación (9 nov 2026): la misma proporción que el producto; su sugerido, igual al precio si se pidió sugerido.
  "var vv=vr?vars(o):o.variations;",
  "if(vr&&c.preciosV===true&&pr!==null){var vj=Number(o.sale_price),fc=vj>0?pr/vj:null,cc=function(n){return Math.round(n*100)/100};vv=vv.map(function(v){if(v.deleted_at)return v;var vt=fc===null?pr:cc(Number(v.sale_price)*fc),sg=su!==null||fc===null?vt:Math.max(vt,cc(Number(v.suggested_price)*fc));return Object.assign({},v,{sale_price:vt,suggested_price:sg})})}",
  "return{cuerpo:{id:o.id,name:c.nombre!==null?c.nombre:o.name,description:ds!==null?ds:o.description,dropi_app_description:o.dropi_app_description,type:o.type,sale_price:pr!==null?pr:num(o.sale_price),suggested_price:su!==null?su:(sa!==null?sa:num(o.suggested_price)),user_id:o.user_id,privated_product:o.privated_product,active:o.active,sku:o.sku,weight:num(o.weight),length:num(o.length),width:num(o.width),height:num(o.height),attribute:at,variations:vv,categories:o.categories,add_stock_in_return:o.add_stock_in_return,private_product_inventories:o.private_product_inventories,user_profit_percentage_product:o.user_profit_percentage_product,is_warehouse_white_brand:o.is_warehouse_white_brand,warehouselected:vr?[]:b,warehouse_previus:null,controlChangesPhotos:[],name_in_guide:c.nombreGuia!==null?c.nombreGuia:(o.name_in_guide!=null?o.name_in_guide:''),shipping_method:o.shipping_method,bar_code:o.bar_code,dropi_product_supplier_increment_fixed:o.dropi_product_supplier_increment_fixed}}",
  "}",
].join("");

const CODIGO = [
  "(function(){",
  "var O=__ORIGEN__;",
  "if(!/^app\\.dropi\\.[a-z]{2}$/.test(location.hostname)){alert('Abre Dropi (app.dropi.pa) con la cuenta de ECOMFIVE y vuelve a pulsar Aplicar en Dropi.');return}",
  "var T=JSON.parse(localStorage.getItem('DROPI_token')||'null'),L=(JSON.parse(localStorage.getItem('DROPI_LoginResult')||'{}')||{}).objects||{};",
  "if(!T||!L.id){alert('No hay una sesión de Dropi en esta pestaña: inicia sesión y vuelve a pulsar.');return}",
  "if(L.type_user!=='SUPPLIER'){alert('Esta sesión no es de proveedor: entra con la cuenta de ECOMFIVE.');return}",
  "var P=location.hostname.split('.').pop(),A='https://'+location.hostname.replace(/^app\\./,'api.')+'/api',H={'Content-Type':'application/json',Accept:'application/json',Authorization:'Bearer '+T,'x-authorization':'Bearer '+T};",
  ARMAR_JS,
  "function pedir(r,m,b){return fetch(A+r,{method:m||'GET',headers:H,body:b?JSON.stringify(b):undefined}).then(function(x){return x.json().catch(function(){return null}).then(function(j){return{ok:x.ok&&!(j&&j.isSuccess===false),s:x.status,j:j}})},function(e){return{ok:false,s:0,j:{message:String(e&&e.message||e)}}})}",
  "function llano(h){return String(h==null?'':h).replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/\\s+/g,' ').trim()}",
  "function motivo(r){return r.s===401?'La sesión de Dropi venció: inicia sesión de nuevo en Dropi.':'Dropi respondió '+r.s+(r.j&&r.j.message?': '+r.j.message:'')+'.'}",
  // El ID del producto que acaba de crear Dropi: lo busca en las formas en que puede venir la respuesta. Si no está, el error lleva
  // lo que respondió Dropi (código, mensaje y las llaves de la respuesta, sin datos del producto), para saber qué pasó (25 oct 2026:
  // la republicación del 8751 se detuvo sin ID y Dropi no había creado nada).
  "function idCreado(j){var o=j&&j.objects,c=[o&&o.id,o&&o.product&&o.product.id,o&&o.product_id,Array.isArray(o)&&o[0]&&o[0].id,typeof o==='number'?o:null,j&&j.id,j&&j.product&&j.product.id,j&&j.data&&j.data.id];for(var i=0;i<c.length;i++){var n=Number(c[i]);if(n>0&&n<1e8&&Math.floor(n)===n)return n}return 0}",
  "function sinId(g){var j=g.j,m=j&&(j.message||j.msg||j.error);return'Dropi no devolvió el ID del producto nuevo (respondió '+g.s+(m?': '+String(m).slice(0,150):'')+(j&&typeof j==='object'?'; llaves: '+Object.keys(j).slice(0,8).join(', ')+(j.objects&&typeof j.objects==='object'?' / objects: '+Object.keys(j.objects).slice(0,8).join(', '):''):'; sin cuerpo')+'). No se creó nada en el sistema.'}",
  REPUBLICAR_JS,
  STOCK_JS,
  PRIVATIZAR_JS,
  RESERVA_JS,
  APAGAR_JS,
  PRIVATIZAR_VARIABLE_JS,
  CREAR_JS,
  // Una foto: se baja del CDN de Dropi y se sube al producto nuevo como lo hace la pantalla de Dropi. Si la subida falla se reintenta
  // una vez con solo «X-Authorization» (la cabecera que manda la pantalla de Dropi) y, si igual falla, `FE` guarda por qué (25 oct
  // 2026: las republicaciones del 8751 y el 10474 crearon el producto nuevo y no pudieron copiar las fotos, sin saber el motivo).
  "var FE='',ST=0;",
  // Cada foto es una sola aunque su nombre cambie (Dropi le antepone un número en cada subida): `ck` es su llave y `nl` el nombre con
  // que se sube, sin esos números (28 oct 2026, PUB-0446: la principal se subía una y otra vez y quedaban 17 iguales).
  CLAVE_FOTO_JS,
  "function unicas(fs){var v={};return fs.filter(function(x){var k=ck(x.nombre);if(v[k])return false;v[k]=1;return true})}",
  // Se baja de su dirección y, si falla, de sus `alternas` (la misma foto en el CDN de Dropi).
  // Cada dirección se pide primero directo (sin la caché del navegador). El CDN de Dropi (CloudFront) guarda copias de las fotos sin la
  // cabecera CORS y, según la compresión que pida el navegador, le toca una de esas y no la deja leer (25 oct 2026, el 10474 y luego
  // todas): entonces la foto se le pide a la ventana de la plataforma, que la baja por el servidor con la sesión de la persona.
  "function porVentana(u){return new Promise(function(ok){var k=String(Math.random()).slice(2),t=setTimeout(function(){fin(null,'la plataforma no respondió')},45000);",
  "function fin(b,e){clearTimeout(t);window.removeEventListener('message',oye);if(!b&&e)FE='no se pudo bajar la foto por la plataforma ('+e+')';ok(b)}",
  "function oye(e){if(e.origin!==O||e.source!==W||!e.data||e.data.tipo!=='foto'||e.data.id!==k)return;fin(e.data.blob instanceof Blob?e.data.blob:null,e.data.error||'sin foto')}",
  "window.addEventListener('message',oye);W.postMessage({tipo:'foto',id:k,url:u},O)})}",
  "function bajar(f){var us=[f.url].concat(Array.isArray(f.alternas)?f.alternas:[]),i=0;var otra=function(){if(i>=us.length)return Promise.resolve(null);var u=us[i++];",
  "var cdn=u.indexOf(CDN+'/')===0,porV=function(){return cdn?porVentana(u).then(function(b){return b||otra()}):otra()};",
  "return fetch(u,{cache:'no-store',credentials:'omit'}).then(function(x){if(!x.ok){FE='no se pudo bajar la foto '+f.nombre+' de '+u.split('/')[2]+' (respondió '+x.status+')';return porV()}return x.blob()},function(e){FE='no se pudo bajar la foto '+f.nombre+' de '+u.split('/')[2]+' ('+String(e&&e.message||e)+')';return porV()})};return otra()}",
  // Una foto de más de ~1 MB se reduce antes de subirla (20 nov 2026, la Turmeric Curcumin: dos PNG de 1,1 y 1,4 MB daban «Failed to fetch» en cada intento —Dropi corta
  // la subida sin dar respuesta— mientras el JPG chico sí subía): se dibuja en un lienzo sobre fondo blanco y se guarda como JPG, bajando la calidad y el tamaño hasta
  // que quepa. Si el navegador no puede (sin lienzo o sin decodificar), se sube la original.
  "var LIM=950000;",
  "async function reducir(b){if(!b||b.size<=LIM)return b;try{var ib=await createImageBitmap(b),w=ib.width,h=ib.height,esc=Math.min(1,2000/Math.max(w,h)),q=0.9,r=null;",
  "for(var i=0;i<6;i++){var cw=Math.max(1,Math.round(w*esc)),ch=Math.max(1,Math.round(h*esc)),cv=typeof OffscreenCanvas==='function'?new OffscreenCanvas(cw,ch):Object.assign(document.createElement('canvas'),{width:cw,height:ch}),cx=cv.getContext('2d');",
  "cx.fillStyle='#fff';cx.fillRect(0,0,cw,ch);cx.drawImage(ib,0,0,cw,ch);r=cv.convertToBlob?await cv.convertToBlob({type:'image/jpeg',quality:q}):await new Promise(function(ok){cv.toBlob(ok,'image/jpeg',q)});",
  "if(r&&r.size<=LIM)break;q=Math.max(0.5,q-0.1);esc=esc*0.85}if(ib.close)ib.close();return r&&r.size<b.size?r:b}catch(e){return b}}",
  "function mb(n){return (n/1048576).toFixed(1).replace('.',',')+' MB'}",
  "async function aJpg(b){try{var ib=await createImageBitmap(b),esc=Math.min(1,1600/Math.max(ib.width,ib.height)),cw=Math.max(1,Math.round(ib.width*esc)),ch=Math.max(1,Math.round(ib.height*esc)),cv=typeof OffscreenCanvas==='function'?new OffscreenCanvas(cw,ch):Object.assign(document.createElement('canvas'),{width:cw,height:ch}),cx=cv.getContext('2d');",
  "cx.fillStyle='#fff';cx.fillRect(0,0,cw,ch);cx.drawImage(ib,0,0,cw,ch);var r=cv.convertToBlob?await cv.convertToBlob({type:'image/jpeg',quality:0.85}):await new Promise(function(ok){cv.toBlob(ok,'image/jpeg',0.85)});if(ib.close)ib.close();return r}catch(e){return null}}",
  "function subir(id,f){return bajar(f).then(function(b0){if(!b0)return false;return reducir(b0).then(function(b){var nom=b===b0?nl(f.nombre):nl(f.nombre).replace(/\\.[a-z0-9]{2,5}$/i,'')+'.jpg';",
  // El nombre debe decir lo que el archivo es (18 dic 2026: el combo navideño 14780 tenía una foto JPEG con nombre «.png» y Dropi cortaba la subida sin responder): se cambia la extensión a la del formato real.
  "var ex={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif'}[b.type];if(ex&&!new RegExp('\\\\.'+(ex==='jpg'?'jpe?g':ex)+'$','i').test(nom))nom=nom.replace(/\\.[a-z0-9]{2,5}$/i,'')+'.'+ex;",
  "var IN=[],tipoDe=function(x){return String(x&&x.type||'?').replace('image/','').toUpperCase()},pausa=function(ms){return new Promise(function(r){setTimeout(r,ms)})};",
  "var mandar=function(h,bb,nn){var d=new FormData();d.append('files',new File([bb],nn,{type:bb.type||'image/jpeg'}));d.append('id',String(id));d.append('main',f.main?'true':'false');",
  "return fetch(A+'/products/photos/upload',{method:'POST',headers:h,body:d}).then(function(x){return x.text().then(function(t){var j=null;try{j=JSON.parse(t)}catch(z){}var ok=x.ok&&!(j&&j.isSuccess===false);",
  "ST=x.status;IN.push(tipoDe(bb)+' '+mb(bb.size)+': '+(ok?'bien':'respondió '+x.status));if(!ok)FE='Dropi no aceptó la foto '+f.nombre+' (respondió '+x.status+(j&&(j.message||j.error)?': '+String(j.message||j.error).slice(0,120):t?': '+t.replace(/\\s+/g,' ').slice(0,120):'')+')';return ok})},function(e){ST=0;IN.push(tipoDe(bb)+' '+mb(bb.size)+': sin respuesta');FE='no se pudo subir la foto '+f.nombre+' ('+String(e&&e.message||e)+'; pesa '+mb(bb.size)+')';return false})};",
  "var H1={Accept:'application/json',Authorization:'Bearer '+T,'x-authorization':'Bearer '+T},H2={Accept:'application/json','X-Authorization':'Bearer '+T};",
  "return mandar(H1,b,nom).then(function(ok){return ok||(ST>=500?false:mandar(H2,b,nom))}).then(function(ok){if(ok||ST!==0)return ok;",
  // Si la subida se corta sin respuesta ni dos veces (18 dic 2026: un PNG de solo 0,4 MB del combo navideño daba «Failed to fetch» en cada «Aplicar en Dropi» mientras las otras fotos sí subían),
  // se reintenta una vez con la foto convertida a JPG (fondo blanco, hasta 1600 px): lo que ya funcionó con las fotos pesadas.
  // Un JPEG que Dropi corta también se reconvierte (18 dic 2026: antes se saltaba porque ya era JPEG y la foto del 14780 nunca subió; al pasarla por el lienzo queda un JPEG limpio, sin perfil de color ni formato raro).
  // Cada intento queda anotado (tipo, peso y qué respondió Dropi) y se cuenta en el error: el 18 dic 2026 el mismo «Failed to fetch» seguía saliendo y no se sabía si el reintento como JPG había corrido.
  // Antes de reintentar como JPG se espera 3 s y, si también se corta sin respuesta, 6 s más (por si Dropi frena las subidas seguidas).
  "return pausa(3000).then(function(){return aJpg(b)}).then(function(j){if(!j){IN.push('JPG: no se pudo convertir');return false}var jn=nom.replace(/\\.[a-z0-9]{2,5}$/i,'')+'.jpg';return mandar(H1,j,jn).then(function(o2){return o2||ST!==0?o2:pausa(6000).then(function(){return mandar(H2,j,jn)})})})}).then(function(ok){if(!ok&&IN.length>1)FE=(FE||'')+' · intentos: '+IN.join(' → ');return ok})})})}",
  "function porque(){return FE?': '+FE:''}",
  // «Republicar (B280)» (12 nov 2026, proceso de Nicol): el ID viejo tiene su stock en la bodega de Dropi (B280), que no podemos mover. Se crea el ID nuevo con
  // `temporal` unidades (100) en una bodega de ECOMFIVE, porque Dropi no deja publicar con 0; se le copian fotos y garantías; se le sacan esas unidades y queda en 0.
  // El viejo NO se toca: sigue vendiendo hasta que Dropi traslada a mano el stock de la B280 al ID nuevo, y se archiva un mes después (tareas del sistema).
  // Un reintento (`c.nuevo`) sigue desde el ID ya creado. Devuelve en `b280` las unidades que el viejo tiene en la bodega de Dropi (para el mensaje a Dropi).
  // «Republicar en Pack x2» (16 dic 2026) usa el mismo camino (`d.pack`): el producto suelto NO se toca y el pack nace con otro nombre, otro nombre de guía y su precio;
  // no hace falta que el suelto tenga stock en la bodega de Dropi y un producto con variaciones se rechaza (`nuevo280` lo dice antes de crear nada).
  "async function republicar280(c,bp,o){",
  "var d=c.datos,pk=d.pack?1:0,bo=bod280(bp),t=Number(d.temporal)||100,id=Number(c.nuevo)||0,k,pr={},ex=0;if(!bo)return{ok:false,error:'No hay una bodega de ECOMFIVE en Dropi para las unidades temporales.'};",
  "bp.forEach(function(x){pr[Number(x.id)]=1});",
  // Con variaciones (12 nov 2026) las unidades de la bodega de Dropi se cuentan por variación; el nuevo nace con las temporales en cada variación.
  "var vr=!pk&&esV(o),nuestras=function(x){var m=esV(x)?unidadesV(x):stockDe(x),s=0,kk;for(kk in m){var bb=Number(String(kk).split('|')[0]);if(pr[bb])s+=m[kk]}return s};",
  "var uo=vr?unidadesV(o):stockDe(o);for(k in uo)if(!pr[Number(String(k).split('|')[0])])ex+=uo[k];",
  "if(!id){if(!ex&&!pk)return{ok:false,error:'El ID '+c.producto+' no tiene stock en la bodega de Dropi (B280): usa «Republicar».'};",
  "var r=vr?nuevoV(o,bp,{precio:c.precio,precioSugerido:c.sugerido},{bodega:bo,temporal:t}):nuevo280(o,bp,bo,t,{precio:c.precio,precioSugerido:c.sugerido,nombre:pk?d.nombre:null,nombreGuia:pk?d.nombreGuia:null});if(r.error)return{ok:false,error:r.error};",
  "var g=await pedir('/products','POST',r.cuerpo);if(!g.ok)return{ok:false,error:motivo(g)};id=idCreado(g.j);if(!id)return{ok:false,error:sinId(g)}}",
  "var f=function(e){return{ok:false,nuevo:id,error:e}};",
  "var b=await pedir('/products/'+id),n=b.j&&b.j.objects;if(!b.ok||!n)return f('Se creó el '+id+', pero no se pudo leer: '+motivo(b));",
  ...FOTOS_GARANTIAS_JS,
  "var q=nuestras(n),cp=(pk?'Unidades temporales del Pack x2 creado desde el ID ':'Unidades temporales de la republicación desde el ID ')+c.producto;if(q>0){var me;",
  "if(esV(n)){var en=await entradasV(n);if(en.error)return f('Se creó el '+id+', pero '+en.error);me=apagadoV(n,bp,false,en.ent,cp)}else{var mm={};mm[String(bo)]=-(stockDe(n)[String(bo)]||0);me=mover(n,bp,mm,cp)}",
  "if(me.error)return f(me.error);if(me.cuerpo){var pe=await pedir('/products/'+id,'PUT',me.cuerpo);if(!pe.ok)return f('Se creó el '+id+', pero no se le pudieron sacar las '+q+' unidades temporales: '+motivo(pe))}}",
  "var v=await pedir('/products/'+id),w=v.j&&v.j.objects,rest=w?nuestras(w):0;",
  "if(!w)return f('Se creó el '+id+', pero no se pudo comprobar su stock: '+motivo(v));if(rest>0)return f('El '+id+' sigue con '+rest+' unidades en la bodega de ECOMFIVE.');",
  "return{ok:true,nuevo:id,b280:ex,stock:0,fotos:Array.isArray(w.gallery)?w.gallery.length:null,fotosFaltan:faltan,archivoPendiente:null,aviso:faltan.length?'No se pudieron copiar '+faltan.length+' foto(s)'+fe+': súbelas a mano en el ID '+id+'.':null}}",
  "async function republicar(c,bp){",
  "var a=await pedir('/products/'+c.producto);if(!a.ok)return{ok:false,error:motivo(a)};",
  "var o=a.j&&a.j.objects;if(!o||Number(o.id)!==Number(c.producto))return{ok:false,error:'Dropi no devolvió el producto.'};",
  "if(Number(o.user_id)!==Number(L.id))return{ok:false,error:'Ese producto no es de este proveedor en Dropi.'};",
  // «Republicar (B280)» (12 nov 2026, proceso de Nicol): el stock está en la bodega de Dropi; se republica aparte (`republicar280`).
  "if(c.datos&&(c.datos.b280||c.datos.pack))return republicar280(c,bp,o);",
  // Con variaciones (1 nov 2026) las unidades se cuentan por bodega y variación y el producto nuevo se arma con sus atributos y variaciones (el precio de cada una se copia igual).
  "var vr=esV(o),id=Number(c.nuevo)||0,st=vr?unidadesV(o):stockDe(o),k;",
  // «Sumar unidades al republicar» (20 nov 2026): las que llegaron van al ID nuevo, además de las que pasan del viejo, en una sola entrada. La meta (`mt`) es
  // lo del viejo más esas: un reintento con el viejo ya vacío no las vuelve a sumar (el nuevo ya tiene más que la meta).
  "var su=c.datos&&!c.datos.b280&&!c.datos.pack&&Number(c.datos.sumar)>0?c.datos:null,mt=Object.assign({},st);",
  "if(su){if(vr)return{ok:false,nuevo:id||undefined,error:'Tiene variaciones: las unidades que llegaron súmalas con el lápiz de stock del ID nuevo.'};var bs=Number(su.bodega);",
  "if(!bp.some(function(x){return Number(x.id)===bs}))return{ok:false,nuevo:id||undefined,error:'La bodega para sumar las unidades no es de ECOMFIVE en Dropi.'};mt[String(bs)]=(mt[String(bs)]||0)+Number(su.sumar)}",
  "var cr='Republicado desde el ID '+c.producto+(su?' + '+Number(su.sumar)+' u. que llegaron':'');",
  // El precio elegido al republicar (27 oct 2026) va al producto nuevo; sin él, queda el del viejo.
  "if(!id){var r=vr?nuevoV(o,bp,{precio:c.precio,precioSugerido:c.sugerido}):nuevo(o,bp,{precio:c.precio,precioSugerido:c.sugerido});if(r.error)return{ok:false,error:r.error};",
  "var g=await pedir('/products','POST',r.cuerpo);if(!g.ok)return{ok:false,error:motivo(g)};",
  "id=idCreado(g.j);if(!id)return{ok:false,error:sinId(g)}}",
  "var f=function(e){return{ok:false,nuevo:id,error:e}};",
  "var b=await pedir('/products/'+id),n=b.j&&b.j.objects;if(!b.ok||!n)return f('Se creó el '+id+', pero no se pudo leer: '+motivo(b));",
  // Sube las fotos que el nuevo no tiene, comparando por nombre (Dropi le antepone un número): contar cuántas tenía y seguir desde ahí
  // repetía una y dejaba fuera la principal si en un intento anterior subió una del medio (25 oct 2026, el 11309).
  // Las fotos copiadas en el sistema (migración 0153) mandan, la principal primero; sin ellas, las de Dropi.
  // Una foto que no se pudo copiar ya no detiene la republicación (8 nov 2026, pedido de Alcides): se termina el trabajo y vuelve en `fotosFaltan`, y el
  // sistema le deja una tarea a quien la pidió para subirla a mano en el ID nuevo (sacándola del viejo).
  ...FOTOS_GARANTIAS_JS,
  "var sn=vr?unidadesV(n):stockDe(n),en={},hay=false;for(k in mt)if((sn[k]||0)<mt[k]){en[k]=mt[k]-(sn[k]||0);hay=true}",
  "if(hay){var me;if(vr){var em=emparejarV(n,en);if(em.error)return f('Se creó el '+id+', pero no se le pudo poner el stock: '+em.error);var e1=await entradasV(n);if(e1.error)return f('Se creó el '+id+', pero no se le pudo poner el stock: '+e1.error);me=entradaV(n,bp,em.porVariacion,e1.ent,cr)}else me=mover(n,bp,en,cr);if(me.error)return f(me.error);",
  "var pe=await pedir('/products/'+id,'PUT',me.cuerpo);if(!pe.ok)return f('Se creó el '+id+', pero no se le pudo poner el stock: '+motivo(pe))}",
  // Con variaciones, antes de sacarle algo al viejo se comprueba que el nuevo quedó con el stock de cada variación: si no, no se toca el viejo.
  "if(vr){var vz=await pedir('/products/'+id),nz=vz.j&&vz.j.objects;if(!vz.ok||!nz)return f('Se creó el '+id+', pero no se pudo comprobar su stock: '+motivo(vz));var s2=unidadesV(nz),m2=[];for(k in st)if((s2[k]||0)<st[k])m2.push(k.slice(k.indexOf('|')+1)||k);if(m2.length)return f('Se creó el '+id+', pero su stock no coincide con el del '+c.producto+' (falta en: '+m2.join(', ')+'): no se le sacó nada al '+c.producto+'.')}",
  "if(vr){if(Object.keys(st).length){var e2=await entradasV(o);if(e2.error)return f(e2.error);var ms2=apagadoV(o,bp,false,e2.ent,'Republicado como ID '+id);if(ms2.error)return f(ms2.error);",
  "if(ms2.cuerpo){var ps2=await pedir('/products/'+c.producto,'PUT',ms2.cuerpo);if(!ps2.ok)return f('Se creó el '+id+', pero no se le pudo sacar el stock al '+c.producto+': '+motivo(ps2))}}}else{",
  "var sa={},hs=false;for(k in st){sa[k]=-st[k];hs=true}",
  "if(hs){var ms=mover(o,bp,sa,'Republicado como ID '+id);if(ms.error)return f(ms.error);",
  "var ps=await pedir('/products/'+c.producto,'PUT',ms.cuerpo);if(!ps.ok)return f('Se creó el '+id+', pero no se le pudo sacar el stock al '+c.producto+': '+motivo(ps))}}",
  // Si Dropi no deja archivar el viejo por órdenes en curso (8 nov 2026, pedido de Alcides), la republicación termina igual: vuelve en `archivoPendiente` y el
  // sistema deja una tarea para archivarlo en un mes. Cualquier otro motivo sigue siendo un error.
  "var pa=null;if(!o.archived){var ar=await pedir('/products/'+c.producto+'/archiveProduct','POST',{});if(!ar.ok){var ma=motivo(ar);if(/PENDIENTE|GUIA GENERADA|SIN MOVIMIENTOS/i.test(ma))pa=ma;else return f('Se creó el '+id+' y el '+c.producto+' quedó sin stock, pero no se pudo archivar: '+ma)}}",
  "var v=await pedir('/products/'+id),w=v.j&&v.j.objects,x=await pedir('/products/'+c.producto),q=x.j&&x.j.objects,tn=w?totalU(w):0,tv=q?totalU(q):0;",
  "if(tv>0)return f('El '+c.producto+' sigue con '+tv+' unidades en Dropi.');",
  "return{ok:true,nuevo:id,stock:tn,fotos:w&&Array.isArray(w.gallery)?w.gallery.length:null,fotosFaltan:faltan,archivoPendiente:pa,aviso:faltan.length?'No se pudieron copiar '+faltan.length+' foto(s)'+fe+': súbelas a mano en el ID '+id+'.':null}}",
  // El stock de cada variación viva de un producto con variaciones, como lo pide la pantalla de Dropi (`get_warehouses_stock`, un pedido por variación).
  "async function entradasV(o){var vs=vivasV(o),r=[];for(var i=0;i<vs.length;i++){var g=await pedir('/products/get_warehouses_stock','POST',{product_id:null,type:'VARIABLE',variation_id:vs[i].id});if(!g.ok||!Array.isArray(g.j&&g.j.objects))return{error:'No se pudo leer el stock de la variación '+(firmaV(vs[i])||vs[i].id)+': '+motivo(g)};r.push(g.j.objects)}return{ent:r}}",
  "async function apagar(c,bp){",
  "var a=await pedir('/products/'+c.producto);if(!a.ok)return{ok:false,error:motivo(a)};",
  "var o=a.j&&a.j.objects;if(!o||Number(o.id)!==Number(c.producto))return{ok:false,error:'Dropi no devolvió el producto.'};",
  "if(Number(o.user_id)!==Number(L.id))return{ok:false,error:'Ese producto no es de este proveedor en Dropi.'};",
  // «Quitar privatización» (30 oct 2026): `c.datos` dice a qué público se le devuelven las unidades del privado. Se anotan al sacarlas (`du`, o las
  // que anotó un intento anterior) y vuelven en cada respuesta con `devuelto`, así el sistema las guarda y un reintento no las devuelve dos veces.
  "var dv=c.datos&&Number(c.datos.publico)>0?c.datos:null,du=dv&&dv.unidades&&typeof dv.unidades==='object'?dv.unidades:null,hecho=!!(dv&&dv.devuelto===true);",
  "var R=function(x){if(dv){x.unidades=du;x.devuelto=hecho}return x};",
  // Con variaciones (1 nov 2026): el stock sale de cada variación, y si hay que devolverle unidades a un público, primero se comprueba —antes de tocar nada— que el público
  // tenga las mismas variaciones.
  // Un producto con stock negativo no se apaga ni se archiva: primero se deja en 0 (2 nov 2026, el 8822 en -96).
  "var ng=negU(o);if(ng<0)return R({ok:false,error:'Dropi muestra '+ng+' unidades (stock negativo): déjalo en 0 con «Cambiar stock» o a mano en Dropi, y se reintenta.'});",
  "var vr=esV(o),ent=null;if(vr){var er=await entradasV(o);if(er.error)return R({ok:false,error:er.error});ent=er.ent}",
  "if(vr&&dv&&!du&&!hecho){var pq=await pedir('/products/'+dv.publico),pz=pq.j&&pq.j.objects;if(!pq.ok||!pz||Number(pz.id)!==Number(dv.publico))return R({ok:false,error:'No se pudo leer el público '+dv.publico+' antes de quitar la privatización: '+motivo(pq)});",
  "if(!esV(pz))return R({ok:false,error:'El público '+dv.publico+' no tiene variaciones y este privado sí: devuelve esas unidades a mano.'});",
  "var ez=emparejarV(pz,unidadesV(o));if(ez.error)return R({ok:false,error:ez.error})}",
  // Quitar la reserva a privados va SOLO, en su propio guardado, y después se vuelve a leer el producto: Dropi, al quitar la reserva, puede sacar él mismo
  // esas unidades. Antes iba junto con la salida del stock y Dropi descontaba dos veces (2 nov 2026: el 8822 tenía 96 reservadas y quedó en -96, el 8445 en -46).
  // Las unidades a devolver se anotan con la lectura de antes de tocar nada.
  "var su0=dv&&!du&&!hecho?(vr?unidadesV(o):stockDe(o)):null;",
  "if(c.quitarPrivados===true&&(Array.isArray(o.private_product_inventories)?o.private_product_inventories:[]).some(function(x){return!x.deleted_at})){",
  "var rq=armar(o,bp,{nombre:null,nombreGuia:null,variable:vr});if(rq.error)return R({ok:false,error:rq.error});",
  "var g0=await pedir('/products/'+c.producto,'PUT',Object.assign({},rq.cuerpo,{private_product_inventories:reservasQuitadas(o.private_product_inventories)}));if(!g0.ok)return R({ok:false,error:motivo(g0)});if(su0)du=su0;",
  "var a0=await pedir('/products/'+c.producto),o0=a0.j&&a0.j.objects;if(!a0.ok||!o0)return R({ok:false,error:'Se quitó la reserva, pero no se pudo volver a leer el producto en Dropi.'});o=o0;",
  "var n0=negU(o);if(n0<0)return R({ok:false,error:'Al quitar la reserva, Dropi dejó el stock en '+n0+': revísalo en Dropi antes de seguir (no se movió nada más).'});",
  "if((Array.isArray(o.private_product_inventories)?o.private_product_inventories:[]).some(function(x){return!x.deleted_at}))return R({ok:false,error:'Dropi no quitó la privatización: quítala a mano en «Productos privados».'});",
  "if(vr){var e0=await entradasV(o);if(e0.error)return R({ok:false,error:e0.error});ent=e0.ent}}",
  "var p=vr?apagadoV(o,bp,c.quitarPrivados===true,ent):apagado(o,bp,c.quitarPrivados===true);if(p.error)return R({ok:false,error:p.error});",
  "if(p.cuerpo){var su=dv&&!du&&!hecho?(vr?unidadesV(o):stockDe(o)):null;var g=await pedir('/products/'+c.producto,'PUT',p.cuerpo);if(!g.ok)return R({ok:false,error:motivo(g)});if(su)du=su;",
  "var d=await pedir('/products/'+c.producto),n=d.j&&d.j.objects;if(!d.ok||!n)return R({ok:false,error:'Se guardó, pero no se pudo comprobar en Dropi.'});",
  "var tv=totalU(n);if(tv>0)return R({ok:false,error:'Dropi sigue mostrando '+tv+' unidades de stock.'});",
  "var nn=negU(n);if(nn<0)return R({ok:false,error:'Dropi dejó el stock en '+nn+' (negativo): revísalo en Dropi; no se archivó.'});",
  "if(c.quitarPrivados===true&&(Array.isArray(n.private_product_inventories)?n.private_product_inventories:[]).some(function(x){return!x.deleted_at}))return R({ok:false,error:'Dropi no quitó la privatización: quítala a mano en «Productos privados».'});",
  "o=n}",
  "if(dv&&du&&!hecho){var tu=0,kd;for(kd in du)tu+=Number(du[kd])||0;if(tu>0){",
  "var pa=await pedir('/products/'+dv.publico),po=pa.j&&pa.j.objects;if(!pa.ok||!po||Number(po.id)!==Number(dv.publico))return R({ok:false,error:'Se quitó la privatización, pero no se pudo leer el público '+dv.publico+': '+motivo(pa)});",
  "if(Number(po.user_id)!==Number(L.id))return R({ok:false,error:'El público '+dv.publico+' no es de este proveedor en Dropi.'});",
  "var me;if(esV(po)){var em=emparejarV(po,du);if(em.error)return R({ok:false,error:'No se le pudieron devolver las unidades al '+dv.publico+': '+em.error});",
  "var e2=await entradasV(po);if(e2.error)return R({ok:false,error:'No se le pudieron devolver las unidades al '+dv.publico+': '+e2.error});",
  "me=entradaV(po,bp,em.porVariacion,e2.ent,'Privatización quitada del ID '+c.producto)}else me=mover(po,bp,du,'Privatización quitada del ID '+c.producto);",
  "if(me.error)return R({ok:false,error:'No se le pudieron devolver las unidades al '+dv.publico+': '+me.error});",
  "var pp=await pedir('/products/'+dv.publico,'PUT',me.cuerpo);if(!pp.ok)return R({ok:false,error:'Se quitó la privatización, pero no se le pudieron devolver las unidades al '+dv.publico+': '+motivo(pp)})}",
  "hecho=true}",
  "if(o.archived)return R({ok:true,archivado:true});",
  "var ar=await pedir('/products/'+c.producto+'/archiveProduct','POST',{});",
  "if(!ar.ok)return R({ok:true,archivado:false,error:'Sin stock en Dropi, pero no dejó archivarlo: '+motivo(ar)+' Si tiene órdenes pendientes, se reintenta en el próximo Aplicar en Dropi.'});",
  "var v=await pedir('/products/'+c.producto),w=v.j&&v.j.objects;",
  "if(v.ok&&w&&!w.archived)return R({ok:true,archivado:false,error:'Se pidió archivarlo, pero Dropi todavía no lo muestra archivado.'});",
  "return R({ok:true,archivado:true})}",
  // ¿La galería del producto ya tiene una foto con ese nombre? (Dropi antepone un número al nombre del archivo: se compara el final.)
  "function tiene(n,nom){var k=ck(nom);return fotosDe(n).some(function(g){return ck(g.nombre)===k})}",
  // Sube a un producto las fotos que le falten; devuelve cuántas no se pudieron subir.
  // `reg` (opcional) es la lista de direcciones que Dropi ya recibió de un intento anterior: esas no se vuelven a subir y las que sí suben se anotan ahí. Dropi cambia el nombre
  // de cada archivo, así que `tiene` (por nombre) no basta para saber cuáles ya están (20 nov 2026, la Turmeric Curcumin llegó a 19 fotos repetidas).
  // Las fotos de la galería del producto con su ID (sin las de las variaciones), la principal primero.
  "function galIds(o){return(Array.isArray(o.gallery)?o.gallery:[]).filter(function(f){return!f.variation_id}).map(function(f){var s=String(f.urlS3!=null?f.urlS3:'').trim()||String(f.url!=null?f.url:'').trim();return{id:Number(f.id),nombre:s.split('/').pop()||'',main:f.main===true}}).sort(function(a,b){return Number(b.main)-Number(a.main)})}",
  // Dejar la galería como se pidió desde la ficha (3 dic 2026, galeria-dropi.ts). Dropi solo deja borrar una foto y subir otra, y la principal es la que se sube marcada.
  // Si la principal y el orden de las que quedan no cambian y las nuevas van al final («quitar»), se suben las nuevas y se borran las que sobran; si no («rehacer»), se
  // suben todas en el orden pedido (la primera como principal) y después se borran todas las de antes. Nunca se borra nada antes de subir todo. Lo decidido en el
  // primer intento (modo, IDs por borrar, direcciones por subir) y las ya subidas vuelven en `galeria` para que un reintento siga desde ahí.
  "async function galeria(id,n,g){",
  "var D=Array.isArray(g.fotos)?g.fotos:[],S=Array.isArray(g.subidas)?g.subidas.slice():[],modo=g.modo,B=modo&&Array.isArray(g.borrar)?g.borrar.slice():null,U=modo&&Array.isArray(g.subir)?g.subir.slice():null;",
  "var st=function(){return{modo:modo,borrar:B,subir:U,subidas:S}},mal=function(e){return{ok:false,error:e,galeria:st()}};",
  "if(!D.length)return mal('El cambio de fotos no trae ninguna foto.');",
  "if(!modo||!B||!U){var G=galIds(n),us={},pos=D.map(function(f){var k=ck(f.nombre);for(var i=0;i<G.length;i++)if(!us[i]&&ck(G[i].nombre)===k){us[i]=1;return i}return -1});",
  "var ex=pos.filter(function(p){return p>=0}),orden=ex.every(function(p,i){return!i||p>ex[i-1]}),alFinal=pos.every(function(p,i){return p>=0||pos.slice(i).every(function(q){return q<0})});",
  "modo=pos[0]===0&&G[0].main&&orden&&alFinal?'quitar':'rehacer';",
  "B=G.filter(function(x,i){return modo==='rehacer'||!us[i]}).map(function(x){return x.id});",
  "U=D.filter(function(f,i){return modo==='rehacer'||pos[i]<0}).map(function(f){return f.url})}",
  "for(var i=0;i<D.length;i++){var f=D[i];if(U.indexOf(f.url)<0||S.indexOf(f.url)>=0)continue;",
  "if(await subir(id,{url:f.url,nombre:f.nombre,main:modo==='rehacer'&&i===0}))S.push(f.url);else return mal('No se pudo subir la foto '+f.nombre+porque()+'. Todavía no se quitó ninguna foto: al reintentar sigue desde ahí.')}",
  "var a=await pedir('/products/'+id),w=a.j&&a.j.objects;if(!a.ok||!w)return mal('Se subieron las fotos, pero no se pudo volver a leer el producto antes de quitar las de antes: '+motivo(a));",
  "var hay={};galIds(w).forEach(function(x){hay[x.id]=1});",
  "for(var j=0;j<B.length;j++){if(!hay[B[j]])continue;var r=await pedir('/product/photos/'+B[j],'DELETE');if(!r.ok)return mal('No se pudo quitar una foto de Dropi: '+motivo(r))}",
  "var v=await pedir('/products/'+id),z=v.j&&v.j.objects;if(!v.ok||!z)return mal('Se cambiaron las fotos, pero no se pudo comprobar en Dropi.');",
  "var Z=galIds(z),qd=Z.filter(function(x){return B.indexOf(x.id)>=0}).length;",
  "if(qd)return mal('Dropi sigue mostrando '+qd+' foto(s) que se pidió quitar.');",
  "if(Z.length!==D.length)return mal('Dropi muestra '+Z.length+' foto(s) y se pidieron '+D.length+'.');",
  "if(!Z.some(function(x){return x.main}))return mal('Dropi no muestra ninguna foto como principal.');",
  "return{ok:true,galeria:st()}}",
  "async function subirFotos(id,n,fs,principal,reg){var mal=0;fs=unicas(fs);for(var i=0;i<fs.length;i++){if(reg&&reg.indexOf(fs[i].url)>=0)continue;if(tiene(n,fs[i].nombre)){if(reg)reg.push(fs[i].url);continue}if(await subir(id,{url:fs[i].url,nombre:fs[i].nombre,main:principal&&i===0})){if(reg)reg.push(fs[i].url)}else mal++}return mal}",
  // Archivar (o sacar de Archivados) un producto en Dropi: `archiveProduct` / `activateProduct` (las que llama el botón de «Mis productos»; se vuelve a leer para
  // comprobar). **No `unarchive`**: Dropi responde bien a esa ruta pero no desarchiva (28 oct 2026, el 8537 «Truly Jelly Booster» quedó archivado).
  "async function archivar(c){",
  "var a=await pedir('/products/'+c.producto);if(!a.ok)return{ok:false,error:motivo(a)};",
  "var o=a.j&&a.j.objects;if(!o||Number(o.id)!==Number(c.producto))return{ok:false,error:'Dropi no devolvió el producto.'};",
  "if(Number(o.user_id)!==Number(L.id))return{ok:false,error:'Ese producto no es de este proveedor en Dropi.'};",
  "var quiere=c.restaurar!==true;if(!!o.archived===quiere)return{ok:true};",
  "var r=await pedir('/products/'+c.producto+(quiere?'/archiveProduct':'/activateProduct'),'POST',{});",
  "if(!r.ok)return{ok:false,error:motivo(r)+(quiere?' Si tiene órdenes pendientes, se reintenta en el próximo Aplicar en Dropi.':'')};",
  "var v=await pedir('/products/'+c.producto),w=v.j&&v.j.objects;",
  "if(!v.ok||!w)return{ok:false,error:'Se pidió, pero no se pudo comprobar en Dropi.'};",
  "if(!!w.archived!==quiere)return{ok:false,error:quiere?'Se pidió archivarlo, pero Dropi todavía no lo muestra archivado.':'Se pidió sacarlo de Archivados, pero Dropi todavía lo muestra archivado.'};",
  "return{ok:true}}",
  // Publicar un producto nuevo: crearlo, subirle las fotos, ponerle las garantías y el stock inicial, y comprobar.
  "async function crear(c,bp){",
  "var d=c.datos;if(!d||!Array.isArray(d.fotos)||!Array.isArray(d.bodegas))return{ok:false,error:'El cambio no trae los datos del producto.'};",
  "var id=Number(c.nuevo)||0,recien=false,k,SUB=Array.isArray(d.subidas)?d.subidas.slice():[];",
  "if(!id){var cs=await pedir('/categories');if(!cs.ok)return{ok:false,error:motivo(cs)};",
  "var ls=cs.j&&(cs.j.objects!==undefined?cs.j.objects:cs.j);if(!Array.isArray(ls))return{ok:false,error:'Dropi no devolvió las categorías.'};",
  "var r=nuevoProducto(d,L.id,bp,ls);if(r.error)return{ok:false,error:r.error};",
  "var g=await pedir('/products','POST',r.cuerpo);if(!g.ok)return{ok:false,error:motivo(g)};",
  "id=idCreado(g.j);if(!id)return{ok:false,error:sinId(g)};recien=true}",
  "var f=function(e){return{ok:false,nuevo:id,error:e,subidas:SUB}};",
  "var b=await pedir('/products/'+id),n=b.j&&b.j.objects;if(!b.ok||!n)return f('Se creó el '+id+', pero no se pudo leer: '+motivo(b));",
  // Un reintento sobre un producto ya creado (9 dic 2026, PUB-0723 y PUB-0776 en Panamá: 43 y 25 intentos): si Dropi ya tiene todas las fotos —alguien completó a mano la que
  // fallaba, y Dropi les cambia el nombre—, no se sube ninguna más. El stock inicial solo se pone en una bodega que sigue en 0 (Dropi no lo tomó al crear): nunca se
  // «completa» hasta las unidades de la creación, porque el producto ya vende y eso sumaría unidades que no existen. Y el nombre no se exige igual: pudo cambiarse después.
  "var esp=unicas(d.fotos).length,mal=!recien&&fotosDe(n).length>=esp?0:await subirFotos(id,n,d.fotos,true,SUB);if(mal)return f('Se creó el '+id+', pero no se pudieron subir '+mal+' foto(s)'+porque()+'.');",
  "var aviso=null;if(recien){var gw=await pedir('/productwarranty/create','POST',{id:id,warranties:GARANTIAS});if(!gw.ok)aviso='Las garantías no se pudieron poner: '+motivo(gw)+' Revísalas en Dropi.'}",
  "var sn=stockDe(n),en={},hay=false;d.bodegas.forEach(function(x){var t=sn[String(x.id)]||0;if(recien?t<x.unidades:!t&&x.unidades>0){en[String(x.id)]=x.unidades-t;hay=true}});",
  "if(hay){var me=mover(n,bp,en,'Stock inicial');if(me.error)return f(me.error);",
  "var pe=await pedir('/products/'+id,'PUT',me.cuerpo);if(!pe.ok)return f('Se creó el '+id+', pero no se le pudo poner el stock: '+motivo(pe))}",
  "var v=await pedir('/products/'+id),w=v.j&&v.j.objects;if(!v.ok||!w)return f('Se creó el '+id+', pero no se pudo comprobar en Dropi.');",
  "var tn=0,sw=stockDe(w);for(k in sw)tn+=sw[k];var nf=fotosDe(w).length;",
  "if(recien&&w.name!==d.nombre)return f('Dropi muestra el nombre «'+w.name+'» en el '+id+'.');",
  "if(nf<esp)return f('El '+id+' tiene '+nf+' foto(s) en Dropi y se esperaban '+esp+'.');",
  // Dejar el stock en 0 (24 nov 2026): es lo último, con todo lo demás ya comprobado. Solo se saca lo que se puso para poder crear (`d.bodegas`), nunca más. Si Dropi no deja, no se
  // reintenta (un reintento volvería a ponerlo): el producto queda publicado y el aviso dice que se saque a mano. Con `quitarTemporal` en false se deja el stock tal cual.
  "if(d.quitarTemporal!==false){var sq={},hq=false;d.bodegas.forEach(function(x){var t=Number(sw[String(x.id)])||0,m=Math.min(t,Number(x.unidades)||0);if(m>0){sq[String(x.id)]=-m;hq=true}});",
  "if(hq){var avq=function(e){aviso=(aviso?aviso+' ':'')+e},mq=mover(w,bp,sq,'Stock temporal para publicar');",
  "if(mq.error)avq('No se pudo dejar el stock en 0: '+mq.error+' Sácalo en Dropi.');",
  "else{var pq=await pedir('/products/'+id,'PUT',mq.cuerpo);if(!pq.ok)avq('No se pudo dejar el stock en 0: '+motivo(pq)+' Sácalo en Dropi.');",
  "else{var vq=await pedir('/products/'+id),wq=vq.j&&vq.j.objects;if(!vq.ok||!wq)avq('Se pidió dejar el stock en 0, pero no se pudo comprobar en Dropi.');",
  "else{tn=0;sw=stockDe(wq);for(k in sw)tn+=sw[k];if(tn>0)avq('Se pidió dejar el stock en 0, pero Dropi todavía muestra '+tn+' unidades: sácalas en Dropi.')}}}}}",
  "return{ok:true,nuevo:id,stock:tn,fotos:nf,aviso:aviso,subidas:SUB}}",
  // Privatizar (26 oct 2026): comprobar el correo, crear el producto privado, ponerle fotos, garantías y stock, asignárselo al dropshipper en
  // «Productos privados» y sacarle esas unidades al público. Cada paso que ya está hecho se salta, así un reintento sigue desde donde quedó:
  // el ID del privado vuelve en `nuevo` aunque falle un paso después, y `salida` avisa que al público ya se le sacó el stock (no se saca dos veces).
  // Las fotos y las garantías del público pasan al privado; si algo de eso falla, solo se avisa (Dropi no las exige a un producto privado).
  "async function copiarAlPrivado(c,o,n,id){",
  "var fs=unicas(Array.isArray(c.fotos)&&c.fotos.length?c.fotos.map(function(x,j){return{url:x.url,nombre:x.nombre,main:j===0,alternas:[]}}):fotosDe(o)),mal=0,avisos=[];",
  "for(var i=0;i<fs.length;i++)if(!tiene(n,fs[i].nombre)&&!(await subir(id,fs[i])))mal++;",
  "if(mal)avisos.push('No se pudieron copiar '+mal+' foto(s)'+porque()+': súbelas a mano al ID '+id+'.');",
  "var gv=await pedir('/productwarranty/show','POST',{product_id:Number(c.producto)}),gn=await pedir('/productwarranty/show','POST',{product_id:id});",
  "var lv=gv.ok&&Array.isArray(gv.j&&gv.j.objects)?gv.j.objects:[],ln=gn.ok&&Array.isArray(gn.j&&gn.j.objects)?gn.j.objects:[];",
  "if(lv.length&&!ln.length){var gw=lv.filter(function(w){return w&&w.name}).map(function(w){return{name:w.name,time:w.time||w.type_time||'DIAS',quantity:Number(w.quantity_time!=null?w.quantity_time:w.quantity)||10,description:w.description&&w.description!=='NULL'&&String(w.description).trim()?w.description:(w.name==='Different order'?'':'Ninguna')}});",
  "var gc=await pedir('/productwarranty/create','POST',{id:id,warranties:gw});if(!gc.ok)avisos.push('Las garantías no se pudieron poner: '+motivo(gc)+' Revísalas en el ID '+id+'.')}",
  "return avisos}",
  // Privatizar un público con variaciones (5 nov 2026): los mismos pasos, con el stock y las reservas por variación. Al público se le saca solo después de comprobar el privado.
  "async function privatizarV(c,bp,o,d){var id=Number(c.nuevo)||0,salida=d.salida===true,k;",
  "var fin=function(e){return{ok:false,nuevo:id||undefined,salida:salida,error:e}};",
  "var e0=errorVar(o,bp,d);if(e0)return fin(e0);",
  "var ur=await pedir('/users/existemail/'+encodeURIComponent(d.correo)+'/false'),u=ur.j&&ur.j.objects;",
  "if(!ur.ok||!u||!u.id)return fin('Dropi no tiene una cuenta con el correo '+d.correo+': revisa que sea el correo con el que el dropshipper entra a Dropi.');",
  "if(u.role_user&&u.role_user.name==='SUPPLIER')return fin('El correo '+d.correo+' es de un proveedor: solo se puede privatizar a un dropshipper.');",
  "if(!id){var r=privadoV(o,bp,d);if(r.error)return fin(r.error);",
  "var g=await pedir('/products','POST',r.cuerpo);if(!g.ok)return fin(motivo(g));",
  "id=idCreado(g.j);if(!id)return fin(sinId(g))}",
  "var b=await pedir('/products/'+id),n=b.j&&b.j.objects;if(!b.ok||!n)return fin('Se creó el '+id+', pero no se pudo leer: '+motivo(b));",
  "var avisos=await copiarAlPrivado(c,o,n,id);",
  // El stock de cada variación del privado, si Dropi no lo tomó al crearlo.
  "var wu=unidadesP(d),sn=unidadesV(n),en={},hay=false;for(k in wu)if((sn[k]||0)<wu[k]){en[k]=wu[k]-(sn[k]||0);hay=true}",
  "if(hay){var em=emparejarV(n,en);if(em.error)return fin('Se creó el '+id+', pero no se le pudo poner el stock: '+em.error);",
  "var e1=await entradasV(n);if(e1.error)return fin('Se creó el '+id+', pero no se le pudo poner el stock: '+e1.error);",
  "var me=entradaV(n,bp,em.porVariacion,e1.ent,'Privatizado a '+d.correo);if(me.error)return fin('Se creó el '+id+', pero no se le pudo poner el stock: '+me.error);",
  "var pe=await pedir('/products/'+id,'PUT',me.cuerpo);if(!pe.ok)return fin('Se creó el '+id+', pero no se le pudo poner el stock: '+motivo(pe));",
  "var b2=await pedir('/products/'+id);if(b2.ok&&b2.j&&b2.j.objects)n=b2.j.objects}",
  "if(!yaReservado(n,Number(u.id),d)){var as=asignacionV(n,bp,u,d);if(as.error)return fin(as.error);",
  "var pa=await pedir('/products/'+id,'PUT',as.cuerpo);if(!pa.ok)return fin('Se creó el '+id+', pero no se le pudo asignar a '+d.correo+': '+motivo(pa));",
  "var b3=await pedir('/products/'+id);if(!b3.ok||!b3.j||!b3.j.objects)return fin('Se asignó a '+d.correo+', pero no se pudo volver a leer el '+id+': '+motivo(b3));n=b3.j.objects}",
  "if(!yaReservado(n,Number(u.id),d))return fin('Dropi no muestra todas las reservas para '+d.correo+' en el '+id+': no se tocó el público.');",
  "var sc=unidadesV(n),fa=[];for(k in wu)if((sc[k]||0)<wu[k])fa.push(k.slice(k.indexOf('|')+1));if(fa.length)return fin('El '+id+' no tiene las unidades de '+fa.join(', ')+': no se tocó el público.');",
  "if(!salida){var e2=await entradasV(o);if(e2.error)return fin(e2.error);var ms=salidaV(o,bp,d,e2.ent,id);if(ms.error)return fin(ms.error);",
  "var ps=await pedir('/products/'+c.producto,'PUT',ms.cuerpo);if(!ps.ok)return fin('El '+id+' quedó asignado a '+d.correo+', pero no se le pudo sacar el stock al '+c.producto+': '+motivo(ps));salida=true}",
  "var v=await pedir('/products/'+id),w=v.j&&v.j.objects;if(!v.ok||!w)return fin('Se privatizó, pero no se pudo comprobar en Dropi.');",
  "if(w.privated_product!==true)return fin('Dropi no muestra el '+id+' como producto privado.');",
  "if(w.name!==d.nombre)return fin('Dropi muestra el nombre «'+w.name+'» en el '+id+'.');",
  "return{ok:true,nuevo:id,stock:totalU(w),salida:true,aviso:avisos.length?avisos.join(' '):null}}",
  "async function privatizar(c,bp){",
  "var d=c.datos;if(!d||!d.correo||!(d.unidades>0)||!d.bodega)return{ok:false,error:'El cambio no trae los datos de la privatización.'};",
  "var a=await pedir('/products/'+c.producto);if(!a.ok)return{ok:false,error:motivo(a)};",
  "var o=a.j&&a.j.objects;if(!o||Number(o.id)!==Number(c.producto))return{ok:false,error:'Dropi no devolvió el producto.'};",
  "if(Number(o.user_id)!==Number(L.id))return{ok:false,error:'Ese producto no es de este proveedor en Dropi.'};",
  "if(pvV(d).length&&esV(o))return privatizarV(c,bp,o,d);",
  "var id=Number(c.nuevo)||0,salida=d.salida===true,bod=String(d.bodega),k;",
  "var fin=function(e){return{ok:false,nuevo:id||undefined,salida:salida,error:e}};",
  "var e0=errorOrigen(o,bp,d);if(e0)return fin(e0);",
  "var ur=await pedir('/users/existemail/'+encodeURIComponent(d.correo)+'/false'),u=ur.j&&ur.j.objects;",
  "if(!ur.ok||!u||!u.id)return fin('Dropi no tiene una cuenta con el correo '+d.correo+': revisa que sea el correo con el que el dropshipper entra a Dropi.');",
  "if(u.role_user&&u.role_user.name==='SUPPLIER')return fin('El correo '+d.correo+' es de un proveedor: solo se puede privatizar a un dropshipper.');",
  // Varios correos en un mismo ID (3 nov 2026): cada correo extra también tiene que ser de un dropshipper de Dropi.
  "var us=[{dt:{correo:d.correo,unidades:d.unidades},u:u}],ex=Array.isArray(d.extras)?d.extras:[];",
  "for(var z=0;z<ex.length;z++){var er=await pedir('/users/existemail/'+encodeURIComponent(ex[z].correo)+'/false'),eu=er.j&&er.j.objects;",
  "if(!er.ok||!eu||!eu.id)return fin('Dropi no tiene una cuenta con el correo '+ex[z].correo+': revisa que sea el correo con el que el dropshipper entra a Dropi.');",
  "if(eu.role_user&&eu.role_user.name==='SUPPLIER')return fin('El correo '+ex[z].correo+' es de un proveedor: solo se puede privatizar a un dropshipper.');",
  "us.push({dt:ex[z],u:eu})}",
  "if(!id){var r=privado(o,bp,d);if(r.error)return fin(r.error);",
  "var g=await pedir('/products','POST',r.cuerpo);if(!g.ok)return fin(motivo(g));",
  "id=idCreado(g.j);if(!id)return fin(sinId(g))}",
  "var b=await pedir('/products/'+id),n=b.j&&b.j.objects;if(!b.ok||!n)return fin('Se creó el '+id+', pero no se pudo leer: '+motivo(b));",
  "var avisos=await copiarAlPrivado(c,o,n,id);",
  // El stock del privado: las unidades que se le reservan, en la bodega elegida (si Dropi no las tomó al crearlo).
  "var sn=stockDe(n),t=sn[bod]||0;",
  "var tt=pvTotal(d);if(t<tt){var mv={};mv[bod]=tt-t;var me=mover(n,bp,mv,'Privatizado a '+d.correo);if(me.error)return fin(me.error);",
  "var pe=await pedir('/products/'+id,'PUT',me.cuerpo);if(!pe.ok)return fin('Se creó el '+id+', pero no se le pudo poner el stock: '+motivo(pe));",
  "var b2=await pedir('/products/'+id);if(b2.ok&&b2.j&&b2.j.objects)n=b2.j.objects}",
  // Una reserva por correo, releyendo el producto entre una y otra: la siguiente parte de lo que Dropi ya tiene (si no, pisaría la anterior).
  "for(var y=0;y<us.length;y++){if(yaAsignado(n,Number(us[y].u.id)))continue;var as=asignacion(n,bp,us[y].u,d,us[y].dt);if(as.error)return fin(as.error);",
  "var pa=await pedir('/products/'+id,'PUT',as.cuerpo);if(!pa.ok)return fin('Se creó el '+id+', pero no se le pudo asignar a '+us[y].dt.correo+': '+motivo(pa));",
  "var b3=await pedir('/products/'+id);if(!b3.ok||!b3.j||!b3.j.objects)return fin('Se asignó a '+us[y].dt.correo+', pero no se pudo volver a leer el '+id+': '+motivo(b3));n=b3.j.objects}",
  "if(!salida){var ms=salidaPublico(o,bp,d,id);if(ms.error)return fin(ms.error);",
  "var ps=await pedir('/products/'+c.producto,'PUT',ms.cuerpo);if(!ps.ok)return fin('El '+id+' quedó asignado a '+d.correo+', pero no se le pudo sacar el stock al '+c.producto+': '+motivo(ps));salida=true}",
  "var v=await pedir('/products/'+id),w=v.j&&v.j.objects;if(!v.ok||!w)return fin('Se privatizó, pero no se pudo comprobar en Dropi.');",
  "var sw=stockDe(w),tn=sw[bod]||0;",
  "if(w.privated_product!==true)return fin('Dropi no muestra el '+id+' como producto privado.');",
  "if(w.name!==d.nombre)return fin('Dropi muestra el nombre «'+w.name+'» en el '+id+'.');",
  "for(var x=0;x<us.length;x++)if(!yaAsignado(w,Number(us[x].u.id)))return fin('Dropi no muestra la reserva para '+us[x].dt.correo+' en el '+id+'.');",
  "if(tn<pvTotal(d))return fin('El '+id+' tiene '+tn+' unidades en Dropi y se esperaban '+pvTotal(d)+'.');",
  "return{ok:true,nuevo:id,stock:tn,salida:true,aviso:avisos.length?avisos.join(' '):null}}",
  // Stock (28 oct 2026): dejar la bodega con las unidades pedidas (entrada o salida por la diferencia con lo que Dropi tiene ahora) y comprobar.
  "async function stock(c,bp){",
  "var d=c.datos;if(!d||!d.bodega||!(Number(d.unidades)>=0))return{ok:false,error:'El cambio no trae la bodega ni las unidades.'};",
  "var a=await pedir('/products/'+c.producto);if(!a.ok)return{ok:false,error:motivo(a)};",
  "var o=a.j&&a.j.objects;if(!o||Number(o.id)!==Number(c.producto))return{ok:false,error:'Dropi no devolvió el producto.'};",
  "if(Number(o.user_id)!==Number(L.id))return{ok:false,error:'Ese producto no es de este proveedor en Dropi.'};",
  "if(d.firma)return stockV(c,bp,d,o);",
  "if(esV(o))return{ok:false,error:'Tiene variaciones: cambia el stock de cada variación en la ficha.'};",
  "var r=ajuste(o,bp,d);if(r.error)return{ok:false,error:r.error};",
  "if(r.cuerpo){var g=await pedir('/products/'+c.producto,'PUT',r.cuerpo);if(!g.ok)return{ok:false,error:motivo(g)}}",
  "var v=await pedir('/products/'+c.producto),n=v.j&&v.j.objects;if(!v.ok||!n)return{ok:false,error:'Se guardó, pero no se pudo comprobar en Dropi.'};",
  "var qf=(Array.isArray(n.warehouse_product)?n.warehouse_product:[]).filter(function(w){return String(w.warehouse_id)===String(d.bodega)})[0],q=qf?Number(qf.stock)||0:0;if(q!==Number(d.unidades))return{ok:false,error:'Dropi muestra '+q+' unidades en esa bodega y se pidieron '+d.unidades+'.'};",
  "var bs=(Array.isArray(n.warehouse_product)?n.warehouse_product:[]).map(function(w){var x=w.warehouse||{};return{id:Number(w.warehouse_id),nombre:x.name!=null?String(x.name):'',stock:Number(w.stock)||0}});",
  "return{ok:true,antes:r.antes,stock:q,bodegas:bs,aviso:d.antes!=null&&Number(d.antes)!==r.antes?'En Dropi había '+r.antes+' (el sistema mostraba '+d.antes+').':null}}",
  // Stock de una variación (5 nov 2026): lo mismo con el stock de esa variación, como la pantalla de Dropi; devuelve lo que quedó para ponerlo en el sistema.
  "async function stockV(c,bp,d,o){",
  "if(!esV(o))return{ok:false,error:'Ese producto ya no tiene variaciones en Dropi.'};",
  "var vv=vivasV(o).filter(function(v){return firmaV(v)===d.firma})[0];if(!vv)return{ok:false,error:'Dropi ya no tiene la variación '+(d.etiqueta||d.firma)+'.'};",
  "var e=await pedir('/products/get_warehouses_stock','POST',{product_id:null,type:'VARIABLE',variation_id:vv.id});if(!e.ok||!Array.isArray(e.j&&e.j.objects))return{ok:false,error:'Dropi no devolvió el stock de la variación: '+motivo(e)};",
  "var r=ajusteV(o,bp,d,e.j.objects);if(r.error)return{ok:false,error:r.error};",
  "if(r.cuerpo){var g=await pedir('/products/'+c.producto,'PUT',r.cuerpo);if(!g.ok)return{ok:false,error:motivo(g)}}",
  "var v=await pedir('/products/'+c.producto),n=v.j&&v.j.objects;if(!v.ok||!n)return{ok:false,error:'Se guardó, pero no se pudo comprobar en Dropi.'};",
  "var fw=function(x){return Array.isArray(x.warehouse_product_variation)?x.warehouse_product_variation:[]},lv=vivasV(n).filter(function(x){return firmaV(x)===d.firma})[0],q=0,vb=[];",
  "if(lv)fw(lv).forEach(function(w){var s=Number(w.stock)||0;if(Number(w.warehouse_id)===Number(d.bodega))q+=s;if(s>0)vb.push({id:Number(w.warehouse_id),stock:s})});",
  "if(q!==Number(d.unidades))return{ok:false,error:'Dropi muestra '+q+' unidades de '+(d.etiqueta||d.firma)+' en esa bodega y se pidieron '+d.unidades+'.'};",
  "var bm={};vivasV(n).forEach(function(x){fw(x).forEach(function(w){var s=Number(w.stock)||0,y=w.warehouse||{},k=Number(w.warehouse_id);if(!bm[k])bm[k]={id:k,nombre:y.name!=null?String(y.name):'',stock:0};bm[k].stock+=s>0?s:0})});",
  "return{ok:true,antes:r.antes,stock:q,bodegas:Object.keys(bm).map(function(k){return bm[k]}),variacion:{firma:d.firma,bodegas:vb},aviso:d.antes!=null&&Number(d.antes)!==r.antes?'En Dropi había '+r.antes+' (el sistema mostraba '+d.antes+').':null}}",
  // Reserva por correo (8 nov 2026, migración 0254): que un correo quede con unas unidades reservadas en el producto (0 = quitarla), sin tocar nada más.
  // Si el correo es nuevo, se comprueba que sea de un dropshipper. Después se relee: si Dropi cambió el stock del producto al tocar la reserva, se avisa.
  "async function reservar(c,bp){",
  "var d=c.datos;if(!d||typeof d.correo!=='string'||!(Number(d.unidades)>=0))return{ok:false,error:'El cambio no trae el correo ni las unidades.'};d={correo:d.correo,unidades:Number(d.unidades)};",
  "var a=await pedir('/products/'+c.producto);if(!a.ok)return{ok:false,error:motivo(a)};",
  "var o=a.j&&a.j.objects;if(!o||Number(o.id)!==Number(c.producto))return{ok:false,error:'Dropi no devolvió el producto.'};",
  "if(Number(o.user_id)!==Number(L.id))return{ok:false,error:'Ese producto no es de este proveedor en Dropi.'};",
  "var c0=d.correo.toLowerCase(),ya=rvVivas(o).some(function(x){return x.email&&String(x.email).toLowerCase()===c0}),u=null;",
  "if(d.unidades>0&&!ya){var ur=await pedir('/users/existemail/'+encodeURIComponent(d.correo)+'/false');u=ur.j&&ur.j.objects;",
  "if(!ur.ok||!u||!u.id)return{ok:false,error:'Dropi no tiene una cuenta con el correo '+d.correo+': revisa que sea el correo con el que el dropshipper entra a Dropi.'};",
  "if(u.role_user&&u.role_user.name==='SUPPLIER')return{ok:false,error:'El correo '+d.correo+' es de un proveedor: solo se reserva a un dropshipper.'}}",
  "var antes=stockT(o),r=reservasPara(o,u,d);if(r.error)return{ok:false,error:r.error};",
  // Un guardado de reservas sobre el producto `p` (el que se acaba de leer): arma el cuerpo, lo manda y dice si Dropi lo aceptó.
  "async function guardarRv(p,us,dd){var rr=reservasPara(p,us,dd);if(rr.error)return{ok:false,error:rr.error};if(!rr.reservas)return{ok:true};",
  "var bb=armar(p,bp,{nombre:null,nombreGuia:null});if(bb.error)return{ok:false,error:bb.error};",
  "var gg=await pedir('/products/'+c.producto,'PUT',Object.assign({},bb.cuerpo,{private_product_inventories:rr.reservas}));return gg.ok?{ok:true}:{ok:false,error:motivo(gg)}}",
  "if(r.reservas){var g=await guardarRv(o,u,d);",
  // Dropi no deja subir la reserva que ya existe por encima de lo que muestra libre (10 nov 2026, José Sinisterra: 14 reservadas + 85 libres, total 99). Como se hacía
  // a mano: se le quita la reserva, se relee para que Dropi cuente todas las unidades, y se vuelve a poner con el total. Si no alcanza, se deja como estaba.
  "if(!g.ok){var mi0=(Array.isArray(o.private_product_inventories)?o.private_product_inventories:[]).filter(function(x){var xe=x.email!=null?x.email:(x.user&&x.user.email?x.user.email:'');return!x.deleted_at&&String(xe).toLowerCase()===c0})[0],mia=mi0?Number(mi0.stock)||0:0;",
  "if(!mi0||!(d.unidades>mia))return{ok:false,error:g.error};",
  "var uu=Object.assign({},mi0.user||{},{id:mi0.user_id});",
  "var q=await guardarRv(o,uu,{correo:d.correo,unidades:0});if(!q.ok)return{ok:false,error:g.error};",
  "var v2=await pedir('/products/'+c.producto),n2=v2.j&&v2.j.objects;",
  "if(!v2.ok||!n2)return{ok:false,error:'Se le quitó la reserva a '+d.correo+' para subirla pero no se pudo volver a leer Dropi: pulsa «Aplicar en Dropi» otra vez para ponerla con '+d.unidades+' unidades.'};",
  "var libre=stockT(n2),ps=await guardarRv(n2,uu,d);",
  "if(libre<antes||!ps.ok){var v3=await pedir('/products/'+c.producto),n3=v3.j&&v3.j.objects,rs3=n3?await guardarRv(n3,uu,{correo:d.correo,unidades:mia}):{ok:false};",
  "var em=libre<antes?'Al quitarle la reserva, el stock de Dropi bajó de '+antes+' a '+libre+' unidades: no se siguió.':'Dropi no dejó reservar '+d.unidades+' unidades a '+d.correo+' ('+libre+' unidades disponibles al quitarle las '+mia+').';",
  "return{ok:false,error:em+(rs3.ok?' La reserva quedó como estaba ('+mia+').':' Pasó algo al devolverle sus '+mia+' unidades: revísalas en Dropi.')}}}}",
  "var v=await pedir('/products/'+c.producto),n=v.j&&v.j.objects;if(!v.ok||!n)return{ok:false,error:'Se guardó, pero no se pudo comprobar en Dropi.'};",
  "var vv=rvVivas(n),mi=vv.filter(function(x){return x.email&&String(x.email).toLowerCase()===c0})[0],tiene=mi?Number(mi.stock)||0:0,despues=stockT(n);",
  "var av=despues!==antes?'El stock del producto en Dropi pasó de '+antes+' a '+despues+' al cambiar la reserva: revísalo.':null;",
  "if(tiene!==d.unidades)return{ok:false,error:'Dropi muestra '+tiene+' unidades reservadas a '+d.correo+' y se pidieron '+d.unidades+'.',reservas:vv,privado:n.privated_product===true,stock:despues,aviso:av};",
  "return{ok:true,reservas:vv,privado:n.privated_product===true,stock:despues,antes:antes,aviso:av}}",
  "async function aplicar(c,bp){",
  "if(c.tipo==='reserva')return reservar(c,bp);",
  "if(c.tipo==='stock')return stock(c,bp);",
  "if(c.tipo==='privatizar')return privatizar(c,bp);",
  "if(c.tipo==='apagar')return apagar(c,bp);",
  "if(c.tipo==='republicar')return republicar(c,bp);",
  "if(c.tipo==='archivar')return archivar(c);",
  "if(c.tipo==='crear')return crear(c,bp);",
  "var a=await pedir('/products/'+c.producto);if(!a.ok)return{ok:false,error:motivo(a)};",
  "var o=a.j&&a.j.objects;if(!o||Number(o.id)!==Number(c.producto))return{ok:false,error:'Dropi no devolvió el producto.'};",
  "if(Number(o.user_id)!==Number(L.id))return{ok:false,error:'Ese producto no es de este proveedor en Dropi.'};",
  "var hay=c.nombre!=null||c.guia!=null||c.precio!=null||c.sugerido!=null||c.descripcion!=null;",
  // Con variaciones (9 nov 2026) el nombre, la descripción y el precio también se cambian: el precio va a cada variación (`preciosV`).
  "if(hay){var vc=o.type==='VARIABLE';var r=armar(o,bp,{nombre:c.nombre,nombreGuia:c.guia,precio:c.precio,precioSugerido:c.sugerido,descripcion:c.descripcion,variable:vc,preciosV:vc});if(r.error)return{ok:false,error:r.error};",
  "var g=await pedir('/products/'+c.producto,'PUT',r.cuerpo);if(!g.ok)return{ok:false,error:motivo(g)}}",
  "var d=await pedir('/products/'+c.producto),n=d.j&&d.j.objects;",
  "if(!d.ok||!n)return{ok:false,error:'Se guardó, pero no se pudo comprobar en Dropi.'};",
  "if(c.descripcion!=null&&llano(n.description)!==llano(c.descripcion))return{ok:false,error:'Dropi sigue mostrando otra descripción.'};",
  "if(c.nombre!==null&&n.name!==c.nombre)return{ok:false,error:'Dropi sigue mostrando el nombre «'+n.name+'».'};",
  "if(c.precio!=null&&Math.abs(Number(n.sale_price)-c.precio)>0.005)return{ok:false,error:'Dropi sigue mostrando el precio $'+n.sale_price+'.'};",
  // Con variaciones, cada una tiene que quedar con el precio que se le mandó.
  "if(c.precio!=null&&hay&&vc){var ex={};(r.cuerpo.variations||[]).forEach(function(x){if(!x.deleted_at)ex[x.id]=x.sale_price});var mv=vars(n).filter(function(x){return!x.deleted_at&&ex[x.id]!=null&&Math.abs(Number(x.sale_price)-ex[x.id])>0.005});if(mv.length)return{ok:false,error:'Dropi sigue mostrando otro precio en '+mv.length+' variación(es).'}}",
  "if(c.sugerido!=null&&Math.abs(Number(n.suggested_price)-c.sugerido)>0.005)return{ok:false,error:'Dropi sigue mostrando el precio sugerido $'+n.suggested_price+'.'};",
  "if(c.guia!==null&&n.name_in_guide!==c.guia)return{ok:false,error:'Dropi sigue mostrando en la guía «'+n.name_in_guide+'».'};",
  "if(Array.isArray(c.fotos)&&c.fotos.length){var mal=await subirFotos(c.producto,n,c.fotos,false);if(mal)return{ok:false,error:'No se pudieron subir '+mal+' foto(s) a Dropi'+porque()+'.'}}",
  "if(c.galeria&&Array.isArray(c.galeria.fotos)&&c.galeria.fotos.length)return galeria(c.producto,n,c.galeria);",
  "return{ok:true}}",
  // Un código por pulsación (20 nov 2026: el Shilajit y 7 productos nuevos se crearon dos y tres veces). Un favorito pulsado antes (uno viejo que la ventana
  // rechazó por desactualizado, o una pulsación repetida) se quedaba escuchando en la pestaña y, al pulsar «Aplicar» en la ventana, aplicaba también: la ventana
  // ahora manda los cambios solo a la última pulsación (`k`), con otro nombre de mensaje («aplicar») que los favoritos viejos no escuchan.
  "if(window.__ecfAplicando){alert('«Aplicar en Dropi» ya está trabajando en esta pestaña: espera a que termine.');return}",
  "var K=Math.random().toString(36).slice(2)+Date.now().toString(36);",
  "var W=window.open(O+'/publicaciones-dropi/aplicar-dropi?p='+P+'&v='+__VERSION__+'&k='+K,'aplicar-dropi','width=560,height=760');",
  "if(!W){alert('El navegador bloqueó la ventana: permite las ventanas emergentes de Dropi y vuelve a pulsar.');return}",
  "window.addEventListener('message',async function f(e){",
  "if(e.origin!==O||e.source!==W||!e.data||e.data.tipo!=='aplicar'||e.data.k!==K)return;window.removeEventListener('message',f);",
  // Si otra pulsación ya está aplicando en esta pestaña, esta no hace nada (le avisa a la ventana).
  "if(window.__ecfAplicando){W.postMessage({tipo:'resultados',resultados:[],ocupado:true},O);return}window.__ecfAplicando=true;",
  "var C=(Array.isArray(e.data.cambios)?e.data.cambios:[]).slice(0,100),R=[];",
  "var u=await pedir('/users/'+L.id),bp=u.ok&&u.j&&u.j.objects&&Array.isArray(u.j.objects.warehouses)?u.j.objects.warehouses:null;",
  "for(var i=0;i<C.length;i++){var c=C[i],x;",
  "try{x=bp?await aplicar(c,bp):{ok:false,error:motivo(u)}}catch(z){x={ok:false,error:String(z&&z.message||z)}}",
  "x.id=c.id;R.push(x);W.postMessage({tipo:'progreso',hechos:i+1,total:C.length},O)}",
  "window.__ecfAplicando=false;W.postMessage({tipo:'resultados',resultados:R},O)});",
  "})();",
].join("");

/**
 * La versión del favorito (pedido de Alcides, 25 oct 2026): sale del propio código (FNV-1a de 32 bits, en hexadecimal), así cambia
 * sola cada vez que cambia el favorito. El favorito la manda al abrir la ventana (`&v=`) y la ventana la compara con esta: si no es
 * la misma, el favorito guardado es viejo y hay que volver a arrastrarlo. Un favorito anterior a esto no manda ninguna.
 */
export const VERSION_FAVORITO = (() => {
  let h = 0x811c9dc5;
  for (let i = 0; i < CODIGO.length; i++) h = Math.imul(h ^ CODIGO.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0").slice(0, 6);
})();

/** El favorito para la plataforma en ese origen (`https://…`, o `http://localhost` para probar), con el prefijo `javascript:`. */
export function marcadorAplicarDropi(origen: string): string {
  const o = new URL(origen);
  if (o.protocol !== "https:" && !(o.protocol === "http:" && (o.hostname === "localhost" || o.hostname === "127.0.0.1"))) throw new Error("El origen del favorito debe ser https.");
  return `javascript:${encodeURIComponent(CODIGO.replace("__ORIGEN__", JSON.stringify(o.origin)).replace("__VERSION__", JSON.stringify(VERSION_FAVORITO)))}`;
}

/** El origen de la pestaña de Dropi de un país («pa» → https://app.dropi.pa), el único al que la ventana le habla. */
export const origenDropi = (pais: string) => (/^[a-z]{2}$/.test(pais) ? `https://app.dropi.${pais}` : null);
