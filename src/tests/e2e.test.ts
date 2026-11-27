// import {describe, it, expect, run} from 'jest-lite';
import { app } from 'photoshop';
import { atom } from 'nanostores'
const executeAsModal = require("photoshop").core.executeAsModal;

import {copyAll} from '../utils/storage';
import {createIndexModel, exportFile} from '../photoshop/exportLayer';
import { storage } from 'uxp';
const fs = storage.localFileSystem;


import { publishCodeHandler } from '../commands/publishCodeHandler';
import { publishAssetsHandler } from '../commands/publishAssetHandler';
import { publishSelectionsHandler } from '../commands/publishSelectionsHandler';

import * as Mustache from 'mustache'
import {getRecursive, getTemplateData } from '../photoshop/exportLayer';

import {getPathsAndPoints} from '../photoshop/getPathPoints';
import {exportPaths} from '../photoshop/exportPaths';


// const path = "<PATH_TO_HOME>/Documents/GitHub/kwik-visual-code/test/src";
const path = "<PATH_TO_HOME>/Documents/GitHub/kwik-visual-code/develop/Solar2D/kwik-editor-proj/Solar2D";
const pathBook = path +"/App/book"
const pathPSD = "<PATH_TO_HOME>/Documents/GitHub/kwik-visual-code/sample-projects/kwikTheCat/story";
//
let orientation = 'landscape';
let distFolder // this is Solar2D root
let bookFolder // App/book
let pluginFolder
let psdFolder
let tmpltFolder
// let distFolder = await fs.getFolder();

const {run, it, describe, expect, skip} = require("./jest-lite/dist/core.js");
const $e2e = atom({init:null, psds:null})

const __dirname = "/";
//
console.log(__dirname)
const options = {
  projects: [__dirname],
  silent: true,
};

const runCLI = async () =>{
  distFolder =  await fs.getEntryWithUrl(`file:${path}`);
  bookFolder = await fs.getEntryWithUrl(`file:${pathBook}`);
  psdFolder =  await fs.getEntryWithUrl(`file:${pathPSD}`);
  pluginFolder  = await fs.getPluginFolder();
  tmpltFolder = await pluginFolder.getEntry("kwik/base-proj/Solar2D") as storage.Folder;
  //
  run(options, options.projects)
  .then((success) => {
    console.log(success);
  })
  .catch((failure) => {
    console.error(failure);
  });
}

let count = 0
let value
const unbindListener = $e2e.subscribe(value => {
  console.log('e2e:', value)
  if (value.init!=null){
    value.init();
    // console.log(psds)
  }else if (value.psds!=null && value.psds.length>0){
    runCLI(); //runCLI is called from src/controllers/PanelController.js
  }
})

describe('Kwik E2E', () => {
  it.skip('init', async () => {
    value = await $e2e.get().init()
  });

  it.skip('open psd', async () => {
    const psds = await $e2e.get().psds
    console.log(psds)
    // open .psd
    try{
      const idx = 2;
      const item = psds[idx]
      const psd = await psdFolder.getEntry(item.name)
      await executeAsModal(async()=>{
        const doc = await app.open(psd);
      },{ "commandName": "Opening..." })

    }catch(e){
      console.log(e)
    }
  })

  it.skip('render layers index', async () => {
    const layerPartial = {"recursive": '{{#layers}}{ {{name}} = { {{>layers}} } },{{/layers}}'};
    //const layerPartial = {"recursive": '{{#layers}}{ {{name}} = { {{>recursive}} } },{{/layers}}'};
    const model = {"name":"page2", "layers":[
      {"name": "background4" },
      {"name": "cloud3" },
      {"name": "cloud2" },
      {"name": "cloud1" },
      {"name": "background3" },
      {"name": "background2" },
      {"name": "background1" },
      {"name": "cat" },
      {"name": "text2" },
      {"name": "text1" }
    ]}

    const tmplt = await getTemplateData("components/pageX/index.lua")
    const out = Mustache.render(tmplt, {"name":model.name, "layers": model.layers, "events":[], "components":[]}, layerPartial);
    console.log(out)

  })

  it.skip('render process index', async () => {

    const model = {"name":"page2", "layers":[
      {"name": "background", "layers":[
        {"name": "cloud3", "layers":[
          {"name": "cloud2", "layers":[
            {"name": "cloud1" },
          ] },
        ] },
      ] },
      {"name": "cat" },
    ]}

    const out = createIndexModel(model.layers)
    console.log(out)

  })

  it.skip('render nested layers index', async () => {
    // const layerPartial = {"recursive": '{{#layers}}{ {{name}} = { {{>layers}} } },{{/layers}}'};
    //const layerPartial = {"recursive": '{{#layers}}{ {{name}} = { {{>recursive}} } },{{/layers}}'};

    const partial = {
      recursive: getRecursive(1),
    };

    const numOfChildren = 3;
    for (let i = 1; i <= numOfChildren; i++) {
      partial[`recursive${i}`] = getRecursive(i + 1);
    }

    const model = {"name":"page2", "layers":[
      {"name": "background", "layers1":[
        {"name": "cloud3", "layers2":[
          {"name": "cloud2", "layers3":[
            {"name": "cloud1" },
          ] },
        ] },
      ] },
      {"name": "cat" },
    ]}

    console.log(partial)

    const tmplt = await getTemplateData("components/pageX/index.lua")
    const out = Mustache.render(tmplt, {"name":model.name, "layers": model.layers, "events":[], "components":[]}, partial);
    console.log(out)

  })

  it.skip('publish code', async () => {
    const psds = await $e2e.get().psds
    const idx = 1;
    psds[idx].selected = true
    await publishCodeHandler({}, [psds[idx]], bookFolder, false);
  })

  it.skip('publish image', async () => {
    const psds = await $e2e.get().psds
    const idx = 2;
    psds[idx].selected = true
    await publishAssetsHandler({}, [psds[idx]], bookFolder);
  })

  it.skip('publish all', async () => {
    const psds = await $e2e.get().psds
    //const idx = 2;
    //psds[idx].selected = true;
    await publishSelectionsHandler(
      {'isAll':true, 'selections':psds, 'isExportCode':true, 'isExportImages':true, 'isExportThumbnails':true},
      psdFolder, bookFolder);
  })

  it.skip('publish 2-3', async () => {
    const psds = await $e2e.get().psds
    psds[2].selected = true;
    psds[3].selected = true;
    await publishSelectionsHandler(
      {'isAll':false, 'selections':psds, 'isExportCode':true, 'isExportImages':true, 'isExportThumbnails':true},
      psdFolder, distFolder);
  })

});

describe('create a solar2d project', () => {
  it.skip('copyAll', async () => {
    await copyAll(tmpltFolder, distFolder);

  })

  it.skip('build.settings', async () => {
    await exportFile("build.settings", {'portrait':orientation==='portrait'},distFolder )
  })
})

describe('get path', ()=>{
  it.skip("getPathsAndPoints", async() =>{
    await getPathsAndPoints();
  })

  it("exportPaths", async() =>{
    const imageFolder =  await fs.getEntryWithUrl(`file:${path}/App/book/assets/images/page3`);
    await exportPaths(app.activeDocument, imageFolder);
  })

})

export {runCLI, $e2e}
