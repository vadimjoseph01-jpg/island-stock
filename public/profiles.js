'use strict';
function profileCan(role, action) {
  const roles = {
    maintain: ['admin', 'inventory_manager'],
    adjust: ['admin', 'inventory_manager'],
    move: ['admin', 'inventory_manager', 'inventory_staff'],
    report: ['admin', 'inventory_manager', 'inventory_staff', 'management'],
    productStatus: ['admin']
  };
  return roles[action]?.includes(role) || false;
}
