import { storage } from 'uxp';
import { app, core, constants,action } from 'photoshop'
import { getImageFolders } from '../utils/assetParser'
import { getFolder, isFile, isFolder } from '../utils/storage';

//https://github.com/t-kuni/js-hira-kata-romanize
const Romanizer = require('js-hira-kata-romanize')

const r = new Romanizer({
  chouon: Romanizer.CHOUON_SKIP
});

function validate(str) {
  let test = str.replace(/\s+/g, '_')
  test = r.romanize(test);
  test = test.replace(/[^A-Z a-z0-9]/, '_')
  test = test.slice(0, 16)
  test = isNaN(test) ? test : "_" + test

  if (test == str) {
    return null
  } else {
    return test
  }
}

export const validateLayerNamesHandler = async (event) => {
  console.log("validateLayerNamesHandler")

  const activeDoc = app.activeDocument;
  const docName = activeDoc.name.replace(".psd", "")
  const docLayers = activeDoc.layers;
  const objs = [];

  // Get document dimensions for boundary checking
  const docWidth = activeDoc.width;
  const docHeight = activeDoc.height;

  // Function to ensure layer is within document boundaries
  // Function to ensure layer is within document boundaries
  // Function to ensure layer is within document boundaries

  const ensureLayerInBounds = async (layer) : Promise<void> => {
    try {
      if (!layer.bounds) {
        console.log(`Layer "${layer.name}" doesn't have bounds property`);
        return;
      }

      const bounds = layer.bounds;
      let moved = false;

      // Calculate layer dimensions from bounds
      const layerWidth = bounds.right - bounds.left;
      const layerHeight = bounds.bottom - bounds.top;

      // Calculate new position if needed
      let newX = bounds.left;
      let newY = bounds.top;

      // Check boundaries
      if (bounds.left > docWidth) {
        newX = docWidth - layerWidth;
        moved = true;
      } else if (bounds.right < 0) {
        newX = 0;
        moved = true;
      }

      if (bounds.top > docHeight) {
        newY = docHeight - layerHeight;
        moved = true;
      } else if (bounds.bottom < 0) {
        newY = 0;
        moved = true;
      }

      // Apply position change if needed
      if (moved && !isNaN(newX) && !isNaN(newY)) {
        console.log(`Moving layer "${layer.name}" from [${bounds.left}, ${bounds.top}] to [${newX}, ${newY}]`);

        const selectCommand = {
          _obj: 'select',
          _target: [
            {
              _ref: 'layer',
              _id: layer.id,
            },
          ],
          makeVisible: true,
          layerID: [layer.id],
          _isCommand: true,
        };

        try {
          // Use batchPlay to set the new position directly
          await action.batchPlay(
            [
              selectCommand,
              {
                _obj: "transform",
                _target: [{ _ref: "layer", _id: layer.id }],
                freeTransformCenterState: {
                  _enum: "quadCenterState",
                  _value: "QCSAverage"
                },
                offset: {
                  _obj: "offset",
                  horizontal: { _unit: "pixelsUnit", _value: newX - bounds.left },
                  vertical: { _unit: "pixelsUnit", _value: newY - bounds.top }
                },
                _isCommand: true
              }
            ],
            { synchronousExecution: true }
          );
          console.log(`Moved layer using batchPlay to [${newX}, ${newY}]`);
        } catch (moveError) {
          console.log(`Failed to move layer "${layer.name}": ${moveError}`);
        }
      }
    } catch (error) {
      console.log(`Error in ensureLayerInBounds for "${layer?.name}": ${error}`);
    }
  };
  //
  const iterator = async (docLayers, parent): Promise<any> => {
    for (let i = 0; i < docLayers.length; i++) {
      const layer = docLayers[i];
      const obj = {};
      obj[docLayers[i].name] = [];

      const changed = validate(layer.name)
      if (changed != null) {
        objs.push(parent + layer.name)
        layer.name = changed
      }

      // Check if the layer is out of bounds and adjust
      await ensureLayerInBounds(layer);

      if (layer.kind == constants.LayerKind.GROUP) {
        await iterator(layer.layers, layer.name + "/");
      }

      if (layer.opacity == 0) {
        layer.opacity = 1;
      }
    }
  }

  await core.executeAsModal(
    async () => {
      await iterator(docLayers, "");
    },
    { commandName: `Validate Layer Names and Positions` }
  );
}