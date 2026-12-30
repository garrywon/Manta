const { test } = require('node:test')
const assert = require('node:assert/strict')
const { widgetBounds, pickerBounds, powerCommand } = require('../electron/traffic-window.cjs')

test('compact and expanded widgets keep an 8 DIP gap even at saved screen corners',()=>{
  const area = {x:-1600,y:40,width:1600,height:860}
  for (const size of [{width:91,height:64},{width:272,height:166}]) {
    assert.deepEqual(widgetBounds({x:-1600,y:40},area,size),{x:-1592,y:48,...size})
    assert.deepEqual(widgetBounds({x:0,y:900},area,size),{x:-8-size.width,y:892-size.height,...size})
  }
})

test('desktop node list stays outside the widget on both sides of the primary monitor',()=>{
  for (const x of [-1280,0,1920]) {
    const area = {x,y:-80,width:1280,height:680}
    for (const y of [-80,165,432]) {
      const box = {x:x+1006,y,width:274,height:168}
      for (const count of [1,3,200]) {
        const list = pickerBounds(box,area,count)
        assert.ok(list.x>=x && list.x+list.width<=x+area.width)
        assert.ok(list.y>=area.y && list.y+list.height<=area.y+area.height)
        assert.ok(list.y+list.height<=box.y-8 || list.y>=box.y+box.height+8)
        assert.ok(list.height>=48 && list.height<=300)
      }
    }
  }
})

test('desktop switch honors the live proxy mode and rejects stale or unrelated actions',()=>{
  const system = {kind:'system',on:true}
  const tun = {kind:'tun',on:true}
  assert.deepEqual(powerCommand({},'system',system),['enable'])
  assert.deepEqual(powerCommand({},'tun',tun),['tun',true])
  assert.deepEqual(powerCommand({running:true,tun:true},'system',{...tun,on:false}),['tun',false])
  assert.deepEqual(powerCommand({running:true,system:true},'tun',{...system,on:false}),['disable'])
  assert.deepEqual(powerCommand({running:true},'tun',{kind:'local',on:false}),['stop'])
  assert.equal(powerCommand({system:true},'system',system),undefined)
  assert.equal(powerCommand({action:'select'},'tun',tun),undefined)
  assert.equal(powerCommand({},'system',tun),undefined)
  assert.equal(powerCommand({},'system',{kind:'restart',on:true}),undefined)
  assert.equal(powerCommand({},'system',null),undefined)
})
