import App from "./App";
const manifest = require("../plugin/manifest.json");

import { entrypoints } from "uxp";
import { stop as stopExporter } from "./exporter";
//panel
import PanelController from "./controllers/PanelController"
//for jest tests
import {showAlert} from "./tests/showAlert"
//import {runCLI} from "./tests/colorCode.test"
// import {runCLI} from "./tests/e2e.test"


const main = async() => {
	const args = { panels: {
		[manifest.entrypoints[0].id]:PanelController(<App />, {})
	},

  plugin: {
    create() {
        console.log("Plugin has been loaded, plugin.create has been triggered.");
    },
    destroy() {
        return new Promise(function (resolve, reject) {
            // The panel's DOM is never unmounted (PanelController.hide just
            // detaches it), so a React effect cleanup cannot be relied on to
            // end the exporter loop. Without this the heartbeat keeps beating
            // after the panel closes, the CLI still reports "connected", and it
            // would enqueue work no panel is there to run.
            stopExporter();
            console.log("Plugin destroyed");
            resolve();
        });
    }
  },

  // commands: {
  // //   showAlert: () => showAlert(),
  //    jest:() => runCLI()
  // },
}
	entrypoints.setup(args)
}

main()

