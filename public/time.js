/* All calendar dates are displayed in the store's Saint Lucia time zone. */
(function(root){
  'use strict';
  const timeZone='America/St_Lucia';
  const dayFormat=new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
  function day(value=new Date()){
    const parts=Object.fromEntries(dayFormat.formatToParts(new Date(value)).map(p=>[p.type,p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }
  const format=(value,options)=>new Intl.DateTimeFormat('en-GB',{timeZone,...options}).format(new Date(value));
  root.InventoryTime={timeZone,day,
    date:(value=new Date())=>format(value,{day:'numeric',month:'short',year:'numeric'}),
    longDate:(value=new Date())=>format(value,{day:'numeric',month:'long',year:'numeric'})};
})(typeof window==='undefined'?globalThis:window);
