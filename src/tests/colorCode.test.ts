// import {describe, it, expect, run} from 'jest-lite';
import { app } from 'photoshop';

const {run, it, describe, expect, skip} = require("./jest-lite/dist/core.js");

//
console.log(__dirname)
const options = {
  projects: [__dirname],
  silent: true,
};

const runCLI = () =>{
  run(options, options.projects)
  .then((success) => {
    console.log(success);
  })
  .catch((failure) => {
    console.error(failure);
  });
}

// const unbindListener = $counter.subscribe(value => {
//   console.log('counter value:', value)
// })

import * as colorCode from "../photoshop/colorCode";
import * as selectLayers from "../photoshop/selectLayer";

describe('select a layer', () => {
  it.skip('get layers by name', async () => {
    //const ret = await selectLayers.getLayerGroupsByName(["GroupA.SubA"]);
    //const ret = await selectLayers.getLayerGroupsByName(["GroupA"]);
    const ret = await selectLayers.getLayerGroupsByName(["GroupA.SubA", "GroupA"]);
    console.log(ret);
  });

  it.skip('set color-code', async () => {

    const ids = [{id:12}, {id:13}]
    // // colorCode.selectLayerById(id)
    const ret = await colorCode.setColorCodeByID(ids, "grain");
    console.log("@@@", ret)

    const colors = await colorCode.getColorCodeByID(ids);
    console.log("@@@", colors)
  });

  it.skip('get color-code', async () => {
    app.activeDocument.layers.forEach(layer=>console.log(layer.id, layer.name))

    console.log("#activeLayers",app.activeDocument.activeLayers.length)
    let myLayer = app.activeDocument.activeLayers.filter(l=>l.name=="hello")[0];
    // console.log("@@@", myLayer.name, myLayer)

    // colorCode.selectLayerById(myLayer.id)
    const colors = await colorCode.getColorCodeByID([myLayer]);
    console.log("@@@", colors)
  });

  it.skip('readfile', async () => {
    // expect(node01_2.top).toBe(226);
    // expect(node01_2.left).toBe(795);
    // console.log(ret)
  });


});

export {runCLI}
