'use strict';
  const suppliers = [
    {id:'S001',name:'North Bay Wholesale',contact:'Mila Kent',email:'orders@northbay.example',phone:'+1 202 555 0101',address:'Warehouse A',active:true},
    {id:'S002',name:'Harbour Distributors',contact:'Jonas Reed',email:'sales@harbour.example',phone:'+1 202 555 0102',address:'Warehouse B',active:true},
    {id:'S003',name:'Green Field Produce',contact:'Tessa Vale',email:'orders@greenfield.example',phone:'+1 202 555 0103',address:'Produce Depot',active:true}
  ];
  const rows = [
    ['P001','Sunfield Rice 5 kg','bag','S001','A-01',20,25,10,'Dry goods'],
    ['P002','Cane Gold Sugar 1 kg','bag','S001','A-02',8,8,10,'Dry goods'],
    ['P003','Baker Choice Flour 2 kg','bag','S001','A-03',0,0,8,'Dry goods'],
    ['P004','Meadow Milk 1 L','bottle','S002','B-01',12,12,12,'Beverages'],
    ['P005','Golden Drop Oil 1 L','bottle','S002','B-02',25,25,8,'Dry goods'],
    ['P006','Ocean Pantry Tuna 185 g','tin','S002','B-03',36,36,12,'Canned goods'],
    ['P007','Fresh Bar Soap 100 g','bar','S002','C-01',9,7,10,'Household'],
    ['P008','Garden Carrots','kg','S003','P-01',18.5,16.25,5,'Produce']
  ];
  const products = rows.map(r=>({id:r[0],code:r[0],name:r[1],unit:r[2],supplierId:r[3],location:r[4],quantity:r[6],reorder:r[7],category:r[8],active:true}));
  const transactions = rows.filter(r=>r[5]>0).map((r,i)=>({id:'O'+String(i+1).padStart(3,'0'),productId:r[0],type:'ADJUSTMENT',quantity:r[5],delta:r[5],before:0,after:r[5],actorId:'U002',reference:'OPENING',reason:'Opening balance',createdAt:`2026-11-05T12:${String(i).padStart(2,'0')}:00.000Z`}));
  [
    ['T1001','P001','RECEIVE',10,20,30,'U003','DEL-041','Delivery received','13:00'],
    ['T1002','P001','ISSUE',-5,30,25,'U003','ISS-001','Issued to kitchen','13:15'],
    ['T1003','P007','ADJUSTMENT',-2,9,7,'U002','ADJ-001','Two damaged bars','13:30'],
    ['T1004','P008','ISSUE',-2.25,18.5,16.25,'U003','ISS-002','Issued to kitchen','13:45']
  ].forEach(r=>transactions.push({id:r[0],productId:r[1],type:r[2],quantity:Math.abs(r[3]),delta:r[3],before:r[4],after:r[5],actorId:r[6],reference:r[7],reason:r[8],createdAt:`2026-11-06T${r[9]}:00.000Z`}));
module.exports = () => structuredClone({revision:0,nextTransaction:1005,products,suppliers,transactions,receiptDrafts:{}});
