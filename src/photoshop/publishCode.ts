import { storage } from 'uxp';
import { app, constants } from 'photoshop'

import { Layer} from 'photoshop/dom/Layer';

import {getFolder, isFile, isFolder, isLayerOutOfBounds} from '../utils/storage';
import {parseCommandFiles, parseLayerFiles, parseComponentFiles } from '../utils/projectParser';
import {exportIndex, exportIndexLua, exportLayerProps, exportLayerAsPng, resettLayer, exportLayerAsPngAndLoad, exportLayerAsJpegAndLoad } from './exportLayer';
import ImageNext from '@spectrum-icons/workflow/ImageNext';
const fs = require('uxp').storage.localFileSystem;

import {exportPaths} from '../photoshop/exportPaths'

type LayoutImage = {
  id: number
  path: string
  originalPath: string
  parentPath?: string
  x: number
  y: number
  width: number
  height: number
  rotation: number
  scaleX: number
  scaleY: number
}

type LayoutGroup = {
  id: number
  imageIds: number[]
  childGroupIds: number[]
  x: number
  y: number
  rotation: number
  scaleX: number
  scaleY: number
}

type LayoutData = {
  canvas: { width: number; height: number }
  images: LayoutImage[]
  groups: LayoutGroup[]
}

export async function publishCode (bookFolder) {
  const docName = app.activeDocument.name.replace(".psd","");
  const docLayers = app.activeDocument.layers;
  const layer: Layer = docLayers[0];

  const docWidth = Number(app.activeDocument.width) || 1920
  const docHeight = Number(app.activeDocument.height) || 1280
  const isPortraitDoc = docHeight > docWidth
  const baseCanvasWidth = isPortraitDoc ? 1280 : 1920
  const baseCanvasHeight = isPortraitDoc ? 1920 : 1280

  const assetRoot = await getFolder('assets', bookFolder);
  const imagesRoot = await getFolder('images', assetRoot);
  const assetFolder = await getFolder(docName, imagesRoot)

  const boundsCalc = (bounds)=>{
    const ret = {bottom:bounds.bottom, top:bounds.top, right:bounds.right, left:bounds.left};
    const xDiff = -(docWidth - baseCanvasWidth)/2
    const yDiff = -(docHeight - baseCanvasHeight)/2
    ret.left +=  xDiff
    ret.right += xDiff
    ret.top += yDiff
    ret.bottom += yDiff
    return ret;
  }

  const buildLayoutData = async (layers: Layer[], currentLayersFolder): Promise<LayoutData> => {
    const layout: LayoutData = {
      canvas: { width: baseCanvasWidth, height: baseCanvasHeight },
      images: [],
      groups: [],
    }

    let nextImageId = 1
    let nextGroupId = 1

    const imageCenterById: Record<number, { x: number; y: number }> = {}
    const groupCenterById: Record<number, { x: number; y: number }> = {}

    const toPngName = (name: string) => {
      if (!name) return 'layer.png'
      if (/\.(png|jpg|jpeg)$/i.test(name)) return name
      return `${name}.png`
    }

    const collectFromLayers = async (entries: Layer[], folder, parentPath = ''): Promise<{ imageIds: number[]; groupIds: number[] }> => {
      const imageIds: number[] = []
      const groupIds: number[] = []
      const orderedLayers: Layer[] = []

      for (let i = 0; i < entries.length; i++) {
        const layer = entries[i]
        if (!layer || !layer.visible || layer.name.indexOf('-') === 0) {
          continue
        }
        orderedLayers.push(layer)
      }

      // Keep the same order semantics as exportLayer(): push in source order, then reverse.
      orderedLayers.reverse()

      for (let i = 0; i < orderedLayers.length; i++) {
        const layer = orderedLayers[i]
        const isGroup = layer.kind === constants.LayerKind.GROUP
        const shouldDrillDown = isGroup && await isFolder(layer.name, folder)

        if (shouldDrillDown) {
          const childFolder = await getFolder(layer.name, folder)
          const childPath = `${parentPath}${layer.name}/`
          const child = await collectFromLayers(layer.layers || [], childFolder, childPath)
          const groupId = nextGroupId++

          let centerX = 0
          let centerY = 0
          let centerCount = 0

          for (let j = 0; j < child.imageIds.length; j++) {
            const id = child.imageIds[j]
            const c = imageCenterById[id]
            if (c) {
              centerX += c.x
              centerY += c.y
              centerCount += 1
            }
          }

          for (let j = 0; j < child.groupIds.length; j++) {
            const id = child.groupIds[j]
            const c = groupCenterById[id]
            if (c) {
              centerX += c.x
              centerY += c.y
              centerCount += 1
            }
          }

          if (centerCount === 0) {
            const b = boundsCalc(layer.bounds)
            centerX = b.right + (b.left - b.right) / 2
            centerY = b.top + (b.bottom - b.top) / 2
            centerCount = 1
          }

          const groupEntry: LayoutGroup = {
            id: groupId,
            imageIds: child.imageIds,
            childGroupIds: child.groupIds,
            x: centerX / centerCount,
            y: centerY / centerCount,
            rotation: 0,
            scaleX: 1,
            scaleY: 1,
          }

          layout.groups.push(groupEntry)
          groupCenterById[groupId] = { x: groupEntry.x, y: groupEntry.y }
          groupIds.push(groupId)
        } else {
          const b = boundsCalc(layer.bounds)
          const fileName = toPngName(layer.name)
          const relativePath = `${parentPath}${fileName}`
          const imageEntry: LayoutImage = {
            id: nextImageId++,
            path: relativePath,
            originalPath: relativePath,
            parentPath: parentPath.replace(/\/$/, ''),
            x: b.right + (b.left - b.right) / 2,
            y: b.top + (b.bottom - b.top) / 2,
            width: b.right - b.left,
            height: b.bottom - b.top,
            rotation: 0,
            scaleX: 1,
            scaleY: 1,
          }

          layout.images.push(imageEntry)
          imageCenterById[imageEntry.id] = { x: imageEntry.x, y: imageEntry.y }
          imageIds.push(imageEntry.id)
        }
      }

      return { imageIds, groupIds }
    }

    await collectFromLayers(layers, currentLayersFolder, '')
    return layout
  }
  // setEntry(entry);
  //
  //let token = fs.createSessionToken(entry);
  //setToken(token);
  //

    /*
    (base) ymmtny@kwiksher mui-tool_tmp % tree
    .
    ├── commands
    │   └── editor
    │       └── layersList
    │           ├── drag.lua
    │           └── select.lua
    ├── models
    │   └── editor
    │       ├── background.lua
    │       ├── plus.lua
    │       └── sidepanel
    │           ├── index.lua
    │           ├── layersList.lua
    │           └── topbar
    │               ├── deleteIcon.lua
    │               ├── deleteIcon_button.lua
    │               ├── index.lua
    │               └── newIcon.lua
    */
  // .lua
  const exportLayer = async (docLayers, layersFolder, modelFolder, parent, docName):Promise<any> => {
    const objs = [];
    for (let i = 0; i < docLayers.length; i++) {
      const layer = docLayers[i];
      const obj = {};
      obj[docLayers[i].name] = [];
      if (layer.visible && layer.name.indexOf("-") !=0  ){
        if (layer.kind == constants.LayerKind.GROUP && await isFolder(layer.name, layersFolder)){
          const sfolder = await getFolder(layer.name, layersFolder);
          const mFolder = await getFolder(layer.name, modelFolder)
          //
          const element = await exportLayer(layer.layers, sfolder, mFolder, parent + layer.name + "/", docName);
          obj[docLayers[i].name] = element;
          //
          if (false == await isFile("index.lua", sfolder)){
            await exportIndexLua(1, sfolder);
          }
          //
          if (await isFile(layer.name + ".lua", layersFolder)){
            const file = await layersFolder.getEntry(layer.name + ".lua");
            await file.delete();
          }
          if (await isFile(layer.name + ".json", modelFolder)){
            const file = await modelFolder.getEntry(layer.name + ".json");
            await file.delete();
          }
        }else{
          await exportLayerProps(i, docLayers[i], boundsCalc(docLayers[i].bounds), layersFolder, modelFolder, parent, docName);
        }
        objs.push(obj);
      }
    }
    return objs.reverse();
  }



  try{
    const modelsRoot = await getFolder('models', bookFolder);
    const modelFolder = await getFolder(docName, modelsRoot);
    // const scenesRoot = await getFolder('scenes', bookFolder);
    // const sceneFolder = await getFolder(docName, scenesRoot);
    const mediatorFolder = await getFolder('mediators', bookFolder)
    const commandRoot = await getFolder('commands', bookFolder);
    const commandFolder = await getFolder(docName, commandRoot);
    const componentRoot = await getFolder('components', bookFolder);
    const componentFolder = await getFolder(docName, componentRoot);
    const layersFolder = await getFolder("layers", componentFolder);

    //
    //const lua_commands = await parseCommandFiles(commandFolder);
    //const lua_components = await parseComponentFiles(componentFolder);
    // firstly
    const layersOfPSD = await exportLayer(docLayers, layersFolder, modelFolder, "", docName);
    // secondly
    //const lua_layers   = await parseLayerFiles(layersFolder, lua_commands);
    //
    // merge
    //
    /*
    ```lua
    local sceneName = ...
    --
    local scene = require('controller.scene').new(sceneName, {
        name = "page01",
        layers = {{bg = {}}, {layerX = {types={button}}}},
        components = {
            audios = {},
            groups = {},
            others = {},
            timers = {},
            variables = {}
        },
        events = {"bg.clickLayer"},
        onInit = function(scene) print("onInit") end
    })

    return scene
    ```
    */

    /*
    let temp = [];
    //
    for (const layerObj of lua_layers){
      Object.keys(layerObj).forEach(key=>{
          if ( key =='events' || key=='types' || key=='weight' ) return;
          const element = layersOfPSD.filter(entry=>{
            Object.keys(entry).forEach(k=>{
              if (k == key){
                return true;
              }
            })
            return false;
          })
          if (element.length == 0 ){
            //add this layerObj from .lua, maybe user added manually
            temp.push(layerObj);
          }else{
            // exists
            //   get entry.weight
            // check types
            element[0].weight = layerObj.weight
            temp.push(element[0])
          }
      })
    }
    // sort by weight
    temp.sort((a,b) =>{
      if (a.weight !=null && b.weight !=null ){
        if (a.weight < b.weight) {
          return 1;
        }else{
          return -1;
        }
      }else{
        return 0;
      }
    })
    */
    // weight is no longer necessary?
    // for ( const child of temp){
    //   child.weight = null;
    // }
    //
    // add lua_commands to layersOfPSD
    // add lua_components to layersOfPSD
    //
    await exportIndex({"name":docName, "layers":layersOfPSD }, bookFolder, modelFolder);

    const layoutData = await buildLayoutData(docLayers, layersFolder)
    try {
      const layoutFile = await assetFolder.createFile("layout.json", { overwrite: true })
      await layoutFile.write(JSON.stringify(layoutData, null, 2))
    } catch (e) {
      console.log("Failed to write layout.json", e)
    }

    // await exportIndex({"name":docName, "layers":temp }, componentFolder, modelFolder);
    // await exportIndex({"name":docName, "layers":temp, "components":lua_components, "events":lua_commands}, componentFolder, modelFolder);
    //
    // const pluginFolder  = await fs.getPluginFolder();
    // const mediatorFile = await pluginFolder.getEntry("kwik/base-proj/Solar2D/App/bookX/mediators/pageXMediator.lua");
    // const copied = await mediatorFile.copyTo(mediatorFolder, {overwrite:false})
    // mediatorFolder.renameEntry(copied, docName+"Mediator.lua", )

    await exportPaths(app.activeDocument, assetFolder)


  }catch(e){
    console.log(e)

  }

}
