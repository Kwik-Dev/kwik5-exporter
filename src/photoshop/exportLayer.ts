import { action, core, app, constants} from 'photoshop';
import { Layer} from 'photoshop/dom/Layer';
import { storage } from 'uxp';
import * as selectLayer from './selectLayer';
import {loadImageFromFolder} from './loadImage';
import {formatText} from 'lua-fmt'; // not working?
import * as luainjs from 'lua-in-js'
import * as luamin from 'lua-format'

//https://stackoverflow.com/questions/48851011/is-it-possible-to-connect-lua-and-javascript
const luaEnv = luainjs.createEnv({
  fileExists: (path) => {
    // Custom file existence check
    return true;
  },
  loadFile: (path) => {
    // Custom file loading logic
    return ""
  },
})

const fs = require('uxp').storage.localFileSystem;
import * as Mustache from 'mustache'
import { Component } from 'react';

let templateMap = new Map<string, string>();

export const getRecursive= (n)=> {
  return `
  {
    {{name}} = { {{ #layers${n}}}{{>recursive${n} }} {{/layers${n}}}
      class={ {{#class${n}}}"{{.}}",{{/class${n}}} }  }
  },
  `;
};

const isTarget = (layer, layerName):boolean =>{
  Object.keys(layer).forEach(key=>{
    if ( key =='class' ){
    } else if (key=='event'){

    } else if (key =="layerName"){
      return true
    }
    return false;
  })
  return false
}

const isClass = (v:any, _class:string):boolean =>{
  for(let j = 1; j<=v.class.length;j++){
    if (v.class[j] == _class){
      return true
    }
  }
  return false
}

export const createLayersModel = (layers, classMap)=>{
  const data = JSON.stringify(layers);
  let copied =  JSON.parse(data);

  const processLayers=(_layers, nLevel)=>{
    for(var i = 0; i<_layers.length;i++){
      var layer = _layers[i]
      var key = layer.parent?layer.parent + "." + layer.name:layer.name;
      // console.log("@@@@", key)
      var classArr = classMap.get(key)
      var newEntry = {'name':layer.name}
      newEntry['class' + nLevel] = classArr
      // var children = {}
      // if(isTarget(layer, layerName) ){
      //   var target = layer[layerName]
      //   if (target.class == null){
      //     newEntry.class = {};
      //   } else{
      //     newEntry.class = target.class
      //   }
      //   if (! isClass(newEntry, _class)){
      //     newEntry.class[#newEntry.class + 1] = _class
      //   }
      // }

      let children = []
      Object.keys(layer).forEach(key=>{
        const value = layer[key]
        if (key =="class"){
        }else if(key=="event"){
        }else if (key == "layers" && value!=null ){
          children = value
        }
      })
      //
      if (children.length > 0){
        newEntry["layers" + nLevel] = children
        processLayers(children, nLevel + 1)
      }else{
      }
      _layers[i] = newEntry
    }
  }

  processLayers(copied, 1)

  return copied
}

export const getTemplateData = async (fileName:string): Promise<string> => {
  let data = templateMap.get(fileName);
  if (data == null){
    // console.log("getTemplateData")
    try{
      let folder  = await fs.getPluginFolder();
      folder  = await folder.getEntry("kwik/base-proj/Solar2D/lua_modules/kwiksher/resources/template");
      // console.log("", folder.nativePath, fileName);
      const file  = await folder.getEntry(fileName);
      data = await file.read()
      //console.log("", data.length)
      templateMap.set(fileName, data);
    }catch(e){
      console.log(e)
    }
  }
  return data;
};

const renderLua = async (tmplt, model, destFolder): Promise<void> => {
  // console.log("renderLua", destFolder.nativePath, model)
  // console.log("", result.length)
  try{
    var result = Mustache.render(tmplt, model);
    const file = await destFolder.createFile(model.name + ".lua",{overwrite: true});
    result = result.replaceAll("&#x2F;", "/");
    result = result.replaceAll("%20", " ");
    result = result.replaceAll("%0D", "/n");

    await file.write(result);
  }catch(e) {
    console.log(e)
    console.log(tmplt)
  }
};

const renderJSON = async (tmplt, model, destFolder): Promise<void> => {
  // console.log("renderJSON", model)
  var jsonString = Mustache.render(tmplt, model);
  try{
    const file = await destFolder.createFile(model.name + ".json",{overwrite: true});
    var result = JSON.stringify(JSON.parse(jsonString),null,2);
    // console.log("", result.length)
    await file.write(result);
  }catch(e) {
    console.log(e)
  }
};

export const exportIndexLua = async (weight:number, destFolder:storage.Folder): Promise<void> => {
  const tmplt = await getTemplateData('components/pageX/layer/index.lua');
  await renderLua(tmplt, {name:"index", weight:weight}, destFolder);
};

export const exportFile= async (filename, model, destFolder:storage.Folder): Promise<void> => {
  const tmplt = await getTemplateData(filename);

  var result = Mustache.render(tmplt, model);
  // console.log("", result.length)
  try{
    const file = await destFolder.createFile(filename,{overwrite: true});
    result = result.replaceAll("&#x2F;", "/");
    await file.write(result);
  }catch(e) {
    console.log(e)
  }
};


function objs2list(arr, parent?) {
  const r = [];
  if (arr){
    arr.forEach(function(obj, index, array) {
      // console.log(obj, index)
      Object.keys(obj).forEach(function(key){
        if (key!="events" && key!="class" && key!="types" && key!="weight"){
          let elements = obj[key];
          if (elements && elements.length > 0 ) {
            if (parent){
              let ret = objs2list(elements, parent + "." + key)
              r.push({"name":key,"layers":ret, "class":elements.class, "parent":parent+ "." + key});
            }else{
              let ret = objs2list(elements, key)
              r.push({"name":key,"layers":ret, "class":elements.class, "parent":null});
            }
          } else{
            if (parent){
              r.push({"name":key,"layers":null, "class":null, "parent":parent});
            }else{
              r.push({"name":key,"layers":null, "class":null, "parent":null});
            }
          }
        }
      });
    })
  }
  return r;
}

function createClassMap(arr) {
  const myMap = new Map()
  const getClass = (layer, parent?) =>{
    for (const v of layer.value){
      if ( v.name == "class") {
        if (parent){
          myMap.set(parent+"." + layer.name, v.value)
        }else{
          myMap.set(layer.name, v.value)
        }
      }else{
        for (const entry of v) {
          if (parent){
            getClass(entry, parent +"." + layer.name)
          }else{
            getClass(entry, layer.name)
          }
        }
      }
    }
  }
  for (const entry of arr) {
    getClass(entry[0])
  }
  return myMap
}

function _createClassMap(arr) {
  const myMap = new Map()

  if (arr){
    arr.forEach(function(obj, index, array) {
      // console.log(obj, index)
      if (obj.name == "components"){
          obj.value.forEach(function(obj){
            if (obj.name == "layers"){
                const getClass = (layer, parent?) =>{
                  for (const v of layer.value){
                    if ( v.name == "class") {
                      if (parent){
                        myMap.set(parent+"." + layer.name, v.value)
                      }else{
                        myMap.set(layer.name, v.value)
                      }
                    }else{
                      for (const entry of v) {
                        if (parent){
                          getClass(entry, parent +"." + layer.name + "." + entry.name)
                        }else{
                          getClass(entry, layer.name+ "." + entry.name)
                        }
                      }
                    }
                  }
                }
                for (const value of obj.value) {
                  getClass(value[0])
                }
            }
          })
      }
    })
  }
  return myMap
}

function objs2map(obj) {
  const myMap = new Map()
  const _objs2list = (obj, parent?) => {
    const r = [];
    if (obj){
        // console.log(obj)
        Object.keys(obj).forEach(function(key){
          if (key!="events" && key!="class" && key!="weight"){
            let elements = obj[key];
            if (elements && elements.length > 0 ) {
              if ( parent ){
                let ret = _objs2list(elements, parent +"." + key)
                r.push({"name":key,"layers":ret, "class":elements.class});
                myMap.set(parent + "."+key, {"layers":ret, "class":elements.class});
              }else{
                let ret = _objs2list(elements, key)
                myMap.set(key, {"layers":ret, "class":elements.class});
              }

            } else{
              r.push({"name":key,"layers":null, "class":null});
              if ( parent ){
                myMap.set(parent + "."+key, {"class":null});
              }else{
                myMap.set(key, {"class":null});
              }
            }
          }
        });
    }
  }
  _objs2list(obj)
  return myMap;
}


var parser = require('luaparse');

const stripWrappingQuotes = (value: string): string => {
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
};

const toStringArray = (values: any): string[] => {
  if (!Array.isArray(values)) {
    return [];
  }

  return values
    .map((value) => {
      if (typeof value === 'string') {
        return stripWrappingQuotes(value);
      }
      if (value && typeof value.name === 'string' && value.value == null) {
        return stripWrappingQuotes(value.name);
      }
      if (value && typeof value.value === 'string') {
        return stripWrappingQuotes(value.value);
      }
      if (value && typeof value.value === 'number') {
        return String(value.value);
      }
      if (value && typeof value.raw === 'string') {
        return stripWrappingQuotes(value.raw);
      }
      return '';
    })
    .filter((value) => value.length > 0);
};

const unwrapEntry = (entry: any): any => {
  if (Array.isArray(entry)) {
    return entry[0];
  }
  return entry;
};

const toRenderableRecursive = (entries: any, level: number): any[] => {
  if (!Array.isArray(entries)) {
    return [];
  }

  const result = [];
  for (const entry of entries) {
    const nodeEntry = unwrapEntry(entry);
    if (!nodeEntry || typeof nodeEntry.name !== 'string') {
      continue;
    }

    const node: any = { name: nodeEntry.name };
    const classValues = [];
    const children = [];
    const valueEntries = Array.isArray(nodeEntry.value) ? nodeEntry.value : [];

    for (const valueEntry of valueEntries) {
      const parsedValueEntry = unwrapEntry(valueEntry);
      if (parsedValueEntry && parsedValueEntry.name === 'class') {
        classValues.push(...toStringArray(parsedValueEntry.value));
      } else if (valueEntry != null) {
        children.push(valueEntry);
      }
    }

    if (classValues.length === 0 && Array.isArray((nodeEntry as any).class)) {
      classValues.push(...toStringArray((nodeEntry as any).class));
    }

    node[`class${level}`] = classValues;
    if (children.length > 0) {
      const renderedChildren = toRenderableRecursive(children, level + 1);
      if (renderedChildren.length > 0) {
        node[`layers${level}`] = renderedChildren;
      }
    }

    result.push(node);
  }

  return result;
};

function astToJs(ast, useClass?): any {
  switch (ast.type) {
    case 'TableConstructorExpression':
      const obj = [];
      for (const field of ast.fields) {
        if (field.type === 'TableKeyString') {
          let value
          if (field.key.name == "layers"){
            value = astToJs(field.value, true);
          }else if (field.key.name == "class" || field.key.name == "short" || field.key.name == "long" || field.key.name == "commands"){
            let entries = []
            for (const _field of field.value.fields) {
              entries.push(astToJs(_field.value, useClass))
            }
            value = entries
          }else if (field.key.name == "audios"){
            value = astToJs(field.value);
          }else if (field.key.name == "groups"){
            value = astToJs(field.value, true);
          }else if (field.key.name == "onInit"){
            let entries = []
            for (const body of field.value.body) {
              let argEntries = []
              for (const arg of body.expression.arguments){
                argEntries.push(arg.raw)
              }
              entries.push({name:body.expression.base.name, args:argEntries})
            }
            value = entries
          }else{
             value = astToJs(field.value, useClass);
          }
          obj.push({name :field.key.name, value: value})
        } else {
          obj.push(astToJs(field.value))
        }
      }
      return obj;
    case 'StringLiteral':
      if (typeof ast.value === 'string' && ast.value.length > 0) {
        return ast.value;
      }
      if (typeof ast.raw === 'string' && ast.raw.length > 0) {
        return stripWrappingQuotes(ast.raw);
      }
      return ''
    case 'Identifier':
      return ast.name;
    case 'NumberLiteral':
      return Number(ast.value);
    case 'BooleanLiteral':
      if (typeof ast.value === 'boolean') {
        return ast.value;
      }
      return ast.value === 'true';
    default:
      console.warn(`Unhandled AST node type: ${ast.type}`);
      return null;
  }
}

export const readIndexLua = async(bookFolder:storage.Folder, pageName:string): Promise<any> => {
  const pagePath = bookFolder.nativePath + "/" + pageName + ".lua";
  const legacyPath = bookFolder.nativePath + "/components/" + pageName + "/index.lua";
  // console.log(pagePath)
  try{
    let file;
    try{
      file = await fs.getEntryWithUrl(`file:${pagePath}`);
    }catch(_e){
      file = await fs.getEntryWithUrl(`file:${legacyPath}`);
    }
    const data = await file.read()
    const ast = parser.parse(data);
    // console.log(JSON.stringify(ast))
    const _ret = astToJs(ast.body[1].init[0])
    const ret = {'layers':[],
        "audios": {short:[], long:[]},
        "groups":[],
        "timers": [],
        "joints": [],
        "variables":[],
        'commands':[],
        'onInit':[] }

    const components = _ret.filter(e=>e.name == "components")[0]
    const getComponentValue = (name: string) => {
      const entry = components.value.filter(e=>e.name == name)[0]
      return entry ? entry.value : []
    }

    ret.layers = getComponentValue("layers")

    const audios  = getComponentValue("audios")
    const shortEntry = Array.isArray(audios) ? audios.filter(e=>e.name=="short")[0] : null
    const longEntry = Array.isArray(audios) ? audios.filter(e=>e.name=="long")[0] : null
    ret.audios.short = shortEntry ? toStringArray(shortEntry.value) : []
    ret.audios.long = longEntry ? toStringArray(longEntry.value) : []

    ret.groups = toRenderableRecursive(getComponentValue("groups"), 1)
    ret.timers = toStringArray(getComponentValue("timers"))
    ret.joints = toStringArray(getComponentValue("joints"))
    ret.variables = toStringArray(getComponentValue("variables"))

    const commandsEntry = _ret.filter(e=>e.name == "commands")[0]
    ret.commands = commandsEntry ? toStringArray(commandsEntry.value) : []

    const onInitEntry = _ret.filter(e=>e.name == "onInit")[0]
    ret.onInit = onInitEntry ? onInitEntry.value : []
    // console.log(JSON.stringify(ret))
    return ret
    // const luaScript = luaEnv.parse(data)
    // console.log(luaScript)
    // const ret = luaScript.exec()
    // console.log(JSON.stringify(ret));
    // return ret
  }catch(e){

    // nofile found
    const ret = {'layers':[],
      "audios": {short:[], long:[]},
      "groups":[],
      "timers": [],
      "joints": [],
      "variables":[],
      'commands':[],
      'onInit':'' }
    return ret
    // console.log(e)
  }
}

export const exportIndex = async (model, bookFolder:storage.Folder, modelFolder:storage.Folder): Promise<void> => {
  const result = JSON.stringify(model.layers)
  try{
    const file = await modelFolder.createFile("index.json",{overwrite: true});
    await file.write(result);
    //https://stackoverflow.com/questions/24190254/include-a-partial-in-mustache-js
    //https://stackoverflow.com/questions/31885263/mustache-js-how-to-create-a-recursive-list-with-an-unknown-number-of-sub-lists
    //
    // components:["audio", "groups", "timers" ...] are fetched from index.lua, layers's class are stored in a map
    // componennts.layers are created from photoshop layers:model.layers, and the map is used to attach a class to the layer entry
    //
    const indexModel = await readIndexLua(bookFolder, model.name)
    // console.log("----- current index.lua components.layers ------")
    // console.log(indexModel)

    const classMap = createClassMap(indexModel.layers)
    // console.log("------- classMap ------")
    // console.log(classMap)

    // console.log("----- model.layers------")
    // console.log(model.layers)

    const layersList = objs2list(model.layers)
    // console.log("-------- layersList----------")
    // console.log(layersList)

    const layers = createLayersModel(layersList, classMap);
    // console.log("-------- layers----------")
    // console.log(layers)

    const partial = {
      recursive: getRecursive(1),
    };

    const numOfChildren = 3;
    for (let i = 1; i <= numOfChildren; i++) {
      partial[`recursive${i}`] = getRecursive(i + 1);
    }

    // "recurse": "<ul class=\"submenu\">{{#menu}}<li>{{item}}{{>recurse}}{{/menu}}</ul>"
    //
    // events =["eventOne", "eventTwo"]
    // const events = indexModel.commands;

    // const components = {
    //   audios:{long:objs2list(indexModel.components.audios.long), short: objs2list(indexModel.components.audios.short)},
    //   groups:objs2list(indexModel.components.groups),
    //   timers:objs2list(indexModel.components.timers),
    //   variables:objs2list(indexModel.components.variables),
    //   joints:objs2list(indexModel.components.joints)
    // };

    const tmplt = await getTemplateData('components/pageX/index.lua');

    // console.log( {"name":model.name, "layers":layers})
    let out = Mustache.render(tmplt, {
      "name":model.name,
      "layers":layers,
      "events":indexModel.commands,
      "audios": indexModel.audios,
      "groups": indexModel.groups,
      "timers": indexModel.timers,
      "joints": indexModel.joints,
      "variables": indexModel.variables,
      "onInit": indexModel.onInit
      }, partial);

    out = luamin.Beautify(out, {
      RenameVariables: false,
      RenameGlobals: false,
      SolveMath: false
    })
    // remove the following message
    /*
    --[[
      Code generated using github.com/Herrtt/luamin.js
      An open source Lua beautifier and minifier.
    --]]
    */
    out = out.replaceAll("&quot;", "");
    const lines = out.split('\n');
    out =  lines.slice(8).join('\n');

    const file1 = await bookFolder.createFile(model.name + ".lua",{overwrite: true});
    await file1.write(out);
    // console.log(out)
  }catch(e) {
    console.log("Error in exportIndex", e)
  }
}

export const _exportIndex = async (model, bookFolder:storage.Folder, modelFolder:storage.Folder): Promise<void> => {
  const result = JSON.stringify(model.layers)
  try{
    const file = await modelFolder.createFile("index.json",{overwrite: true});
    await file.write(result);
  }catch(e) {
    console.log(e)
  }

  //https://stackoverflow.com/questions/24190254/include-a-partial-in-mustache-js
  //https://stackoverflow.com/questions/31885263/mustache-js-how-to-create-a-recursive-list-with-an-unknown-number-of-sub-lists
  const indexModel = await readIndexLua(bookFolder, model.name)
  // console.log("----- current index.luad------")
  // console.log(indexModel.components.layers)

  const classMap = objs2map(indexModel.components.layers)
  const layersList = objs2list(model.layers)

  const layers = createLayersModel(layersList, classMap);


  //const layerPartial = {"recursive": '{{#layers}}{ {{name}} = { {{>layers}} } },{{/layers}}'};
  //const layerPartial = {"recursive": '{{#layers}}{ {{name}} = { {{>recursive}} } },{{/layers}}'};

  // Sample usage (assuming a rendering function like Mustache.js)
  const partial = {
    recursive: getRecursive(1),
  };

  const numOfChildren = 3;
  for (let i = 1; i <= numOfChildren; i++) {
    partial[`recursive${i}`] = getRecursive(i + 1);
  }

  // "recurse": "<ul class=\"submenu\">{{#menu}}<li>{{item}}{{>recurse}}{{/menu}}</ul>"
  //
  // events =["eventOne", "eventTwo"]
  const events = indexModel.commands;

  const components = {
    audios:objs2list(indexModel.components.filter().audios),
    groups:objs2list(indexModel.components.groups),
    timers:objs2list(indexModel.components.timers),
    variables:objs2list(indexModel.components.variables),
    joints:objs2list(indexModel.components.joints)
  };

  const tmplt = await getTemplateData('components/pageX/index.lua');

  // console.log( {"name":model.name, "layers":layers})
  const out = Mustache.render(tmplt, {
     "name":model.name,
     "layers":layers,
     "events":events,
     "audios": components.audios,
     "groups": components.groups,
     "timers": components.timers,
     "joints": components.joints,
     "variables": components.variables,
     "onInit": indexModel.onInit
    }, partial);

  try{
    const file = await bookFolder.createFile(model.name + ".lua",{overwrite: true});
    await file.write(out);
    // console.log(out)
  }catch(e) {
    console.log(e)
  }
};

export const exportLayerProps = async (index, layer: Layer, bounds, layersFolder:storage.Folder, modelFolder:storage.Folder, parent:string, docName:string): Promise<void> => {
  // console.log("exportLayerProps");

  let props = {
    bounds    : bounds,
    opacity   : layer.opacity,
    blendMode : layer.blendMode,
    height    : bounds.bottom-bounds.top,
    width     : bounds.right -bounds.left,
    kind      : layer.kind,
    name      : layer.name,
    x         : bounds.right + (bounds.left -bounds.right)/2,
    y         : bounds.top + (bounds.bottom - bounds.top)/2,
    alpha     : layer.opacity/100,
    parent    : parent,
    weight    : index,
    page      : docName
  }

  const options = {
    align: "",
    randXStart: "nil",
    randXEnd: "nil",
    randYStart: "nil",
    randYEnd: "nil",
    scaleW: "nil",
    scaleH: "nil",
    rotation: "nil",
    layerAsBg: "nil",
    kwk: "nil",
    fontSize: "nil"
  }

  let merged = Object.assign({},props,options);

  if (layer.kind === constants.LayerKind.TEXT) {
    const textItem = layer.textItem;
    const textProperties = {
      contents: textItem.contents,
      font: textItem.characterStyle.font,
      fontSize: Math.ceil(textItem.characterStyle.size),
      alignment: textItem.paragraphStyle.justification,
      color: textItem.characterStyle.color.rgb,
      orientation:textItem.orientation
      // leading: textItem.characterStyle.leading,
      // tracking: textItem.characterStyle.tracking,
      // baselineShift: textItem.characterStyle.baselineShift,
      // underline: textItem.characterStyle.underline,
      // strikethrough: textItem.characterStyle.strikeThrough,
      // isParagraphText: textItem.isParagraphText,
      // isPointText: textItem.isPointText,
    };
    let contents:any =  encodeURI(textProperties.contents)
    contents = contents.replaceAll("&#x2F;", "/");
    contents = contents.replaceAll("%20", " ");
    contents = contents.replaceAll("%0D", "/n");
    console.log(contents)
    textProperties.contents = decodeURI(contents)
    //
    merged = Object.assign(merged,textProperties);
  }

  const tmplt = await getTemplateData('components/pageX/layer/layer_image.lua');
  //console.log(tmplt)
  await renderLua(tmplt, merged, layersFolder);
  //
  const tmpltJSON = await getTemplateData('models/pageX/layer_image.json');
  await renderJSON(tmpltJSON, merged, modelFolder);

  // const tmplt = 'My favorite template engine is {{it.favorite}}.'
  // var data = {
  //   name:'test'
  //   favorite: 'Squirrelly'
  // }
  // await renderLua(data, tmplt, destFolder);
};

export const exportLayerAsPng = async (layer:Layer, path:string, imageSuffix:string): Promise<boolean> => {
  const { id, name } = layer;
  let success = true
  // console.log("exportLayerAsPng",imageSuffix, name);
  // console.log("", path)

  //await selectLayerById(id);
  const selectCommand = 	  {
    _obj: 'select',
    _target: [
      {
      _ref: 'layer',
       _id: id,
      },
    ],
    makeVisible: false,
    layerID: [id],
    _isCommand: false,
  }

  //https://forums.creativeclouddeveloper.com/t/layer-transformation-in-a-for-loop/4524/3
  function transformFactory(widthPercent, heightPercent){
      return {
            _obj: "transform",
            _target: [
                {
                    _ref: "layer",
                    _enum: "ordinal",
                    _value: "targetEnum"
                }
            ],
            freeTransformCenterState: {
                _enum: "quadCenterState",
                _value: "QCSAverage"
            },
            width: {
                _unit: "percentUnit",
                _value: widthPercent
            },
            height: {
                _unit: "percentUnit",
                _value: heightPercent
            },
            interfaceIconFrameDimmed: {
                _enum: "interpolationType",
                _value: "bicubic"
            },
            _options: {
                dialogOptions: "dontDisplay"
            }
        }
  }

  const layerProperties = (id, opacity) =>{
    return  {
      "_obj": "set",
      "_target": [
        {
            "_ref": "layer",
            "_id": id
        }
      ],
      "to": {
        "_obj": "layer",
        "opacity": opacity
      },
      "_isCommand": true
  }
  }

  const exportCommand = {
    _obj: 'exportSelectionAsFileTypePressed',
    _target: { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' },
    fileType: 'png',
    quality: 32,
    metadata: 0,
    //destFolder: destFolder.nativePath,
    destFolder: path,
    sRGB: true,
    openWindow: false,
    _options: { dialogOptions: 'dontDisplay' },
  };

  const orginal_opacity = layer.opacity

  await core.executeAsModal(
    async () => {
      // if (imageSuffix == '2x'){
      //   await action.batchPlay([selectCommand, transformFactory(50, 50), exportCommand], { modalBehavior: 'execute'}); //, synchronousExecution:false

      // }else if(imageSuffix == '1x'){
      //   await action.batchPlay([selectCommand, transformFactory(25, 25), exportCommand], { modalBehavior: 'execute' }); //,synchronousExecution:false
      console.log(layer.name, layer.kind )
      // }else{
        try{
          // console.log("action.batchPlay select export")
          // await action.batchPlay([selectCommand,layerProperties(id, 100),layer exportCommand], { modalBehavior: 'execute', synchronousExecution:true }); //synchronousExecution:false
          await action.batchPlay([selectCommand, exportCommand], { modalBehavior: 'execute', synchronousExecution:true }); //synchronousExecution:false
        }catch(e){
          console.log(e);
          success = false
        }
        // console.log("action.batchPlay layerProperties")
        await action.batchPlay([layerProperties(id, orginal_opacity)], { modalBehavior: 'execute', synchronousExecution:true }); //synchronousExecution:false

      // }


    },
    { commandName: `Export ${layer.name} Layer As PNG process` }
  );

  return success
};

export const exportLayerAsPngTest = async (layer:Layer, path:string, imageSuffix:string): Promise<void> => {
  const { id, name } = layer;

  // console.log("exportLayerAsPngTest",imageSuffix, name);
  // console.log("", path)

  //await selectLayerById(id);
  const selectCommand = 	  {
    _obj: 'select',
    _target: [
      {
      _ref: 'layer',
       _id: id,
      },
    ],
    makeVisible: false,
    layerID: [id],
    _isCommand: false,
  }

  const layerProperties = (id, opacity) =>{
    return  {
      "_obj": "set",
      "_target": [
        {
            "_ref": "layer",
            "_id": id
        }
      ],
      "to": {
        "_obj": "layer",
        "opacity": opacity
      },
      "_isCommand": true
  }
  }

  const exportCommand = {
    _obj: 'exportSelectionAsFileTypePressed',
    _target: { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' },
    fileType: 'png',
    quality: 32,
    metadata: 0,
    //destFolder: destFolder.nativePath,
    destFolder: path,
    sRGB: true,
    openWindow: false,
    _options: { dialogOptions: 'dontDisplay' },
  };

  await core.executeAsModal(
    async () => {

      const orginal_opacity = layer.opacity

        try{
          // console.log("action.batchPlay select layerProperties")
          await action.batchPlay([selectCommand, layerProperties(id, 100)], { modalBehavior: 'execute', synchronousExecution:true }); //synchronousExecution:false
          // console.log("export")
          await action.batchPlay([exportCommand], { modalBehavior: 'execute', synchronousExecution:true }); //synchronousExecution:false
        }catch(e){
          console.log(e);
        }
        // console.log("action.batchPlay layerProperties")
        await action.batchPlay([layerProperties(id, orginal_opacity)], { modalBehavior: 'execute', synchronousExecution:true }); //synchronousExecution:false

      // }

    },
    { commandName: `Export ${layer.name} Layer As PNG start` }
  );


};

export const resettLayer = async (layer:Layer, path:string, imageSuffix:string): Promise<void> => {
  const { id, name } = layer;

  //await selectLayerById(id);
  const selectCommand = 	  {
    _obj: 'select',
    _target: [
      {
      _ref: 'layer',
       _id: id,
      },
    ],
    makeVisible: false,
    layerID: [id],
    _isCommand: false,
  }

  //https://forums.creativeclouddeveloper.com/t/layer-transformation-in-a-for-loop/4524/3
  function transformFactory(widthPercent, heightPercent){
      return {
            _obj: "transform",
            _target: [
                {
                    _ref: "layer",
                    _enum: "ordinal",
                    _value: "targetEnum"
                }
            ],
            freeTransformCenterState: {
                _enum: "quadCenterState",
                _value: "QCSAverage"
            },
            width: {
                _unit: "percentUnit",
                _value: widthPercent
            },
            height: {
                _unit: "percentUnit",
                _value: heightPercent
            },
            interfaceIconFrameDimmed: {
                _enum: "interpolationType",
                _value: "bicubic"
            },
            _options: {
                dialogOptions: "dontDisplay"
            }
        }
  }

    await core.executeAsModal(
    async () => {

      if (imageSuffix == '2x'){
        await action.batchPlay([selectCommand, transformFactory(200, 200)], { modalBehavior: 'execute'}); //, synchronousExecution:false

      }else if(imageSuffix == '1x'){
        await action.batchPlay([selectCommand, transformFactory(400, 400)], { modalBehavior: 'execute' });//, synchronousExecution:false

      }
    },
    { commandName: `Export ${layer.name} Layer As PNG Reset` }
  );

};



export const exportLayerAsPngAndLoad = async (layer:Layer, folder:any): Promise<string> => {
  const { id, name } = layer;
  const tempFolder = await storage.localFileSystem.getTemporaryFolder();
//  const destFolder = await tempFolder.createFolder(`${Math.round(Math.random() * 1000000)}`);
  const destFolder = (folder!=null)?folder:tempFolder;
  const path = (folder!=null)?folder.nativePath:tempFolder.nativePath;

  // console.log("exportLayerAsPngAndLoad",id, name);
  // console.log("", path)

  await core.executeAsModal(
    async () => {
      await selectLayer.selectLayerById(id);
      const exportCommand = {
        _obj: 'exportSelectionAsFileTypePressed',
        _target: { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' },
        fileType: 'png',
        quality: 32,
        metadata: 0,
        //destFolder: destFolder.nativePath,
        destFolder: path,
        sRGB: true,
        openWindow: false,
        _options: { dialogOptions: 'dontDisplay' },
      };
      await action.batchPlay([exportCommand], { modalBehavior: 'execute' }); //synchronousExecution:false
    },
    { commandName: `Export ${layer.name} Layer As PNG` }
  );
  try {
    const image = await loadImageFromFolder(destFolder, name, 10);
    return image;
  } catch (e) {
    console.error(`Error loading image: ${e}`);
  }
  //await destFolder.delete();
  return '';
};

export const exportLayerAsJpegAndLoad = async (layer:Layer): Promise<string> => {
  const { id, name } = layer;
  const tempFolder = await storage.localFileSystem.getTemporaryFolder();
//  const destFolder = await tempFolder.createFolder(`${Math.round(Math.random() * 1000000)}`);
  const destFolder = tempFolder;

  // console.log(id, name);
  // console.log(destFolder.nativePath)

  await core.executeAsModal(
    async () => {
      await selectLayer.selectLayerById(id);

      //await resizeLayer();

      const exportCommand = {
        _obj: 'exportSelectionAsFileTypePressed',
        _target: { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' },
        fileType: 'jpg',
        jpegQuality: 8,
        metadata: 0,
        destFolder: destFolder.nativePath,
        sRGB: true,
        openWindow: false,
        _options: { dialogOptions: 'dontDisplay' },
      };
      await action.batchPlay([exportCommand], { modalBehavior: 'execute' }); //synchronousExecution:false
    },
    { commandName: `Export ${layer.name} Layer As JPG` }
  );
  try {
    const image = await loadImageFromFolder(destFolder, name, 10);
    return image;
  } catch (e) {
    console.error(`Error loading image: ${e}`);
  }
  //await destFolder.delete();
  return '';
};


export const resizeLayer = async () => {
      const command = {
          _obj: "transform",
          _target: [
            {
                _ref: "layer",
                _enum: "ordinal",
                _value: "targetEnum"
            }
          ],
          freeTransformCenterState: {
            _enum: "quadCenterState",
            _value: "QCSAverage"
          },
          offset: {
            _obj: "offset",
            horizontal: {
                _unit: "pixelsUnit",
                _value: 0
            },
            vertical: {
                _unit: "pixelsUnit",
                _value: 0
            }
          },
          width: {
            _unit: "percentUnit",
            _value: 50
          },
          height: {
            _unit: "percentUnit",
            _value: 50
          },
          interfaceIconFrameDimmed: {
            _enum: "interpolationType",
            _value: "bicubic"
          },
          _options: {
            dialogOptions: "dontDisplay"
          }
      }
      await action.batchPlay([command], { modalBehavior: 'execute' }); //synchronousExecution:false
}