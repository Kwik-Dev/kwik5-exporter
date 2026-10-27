import App from "./App";
const manifest = require("../plugin/manifest.json");

import { entrypoints } from "uxp";
import { startFromPersisted, stop as stopExporter } from "./exporter";
import { forgetAll as forgetThumbnails } from "./photoshop/psdThumbnails";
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
        // Resume polling here, not only in the panel's React effect: a UDT reload
        // re-creates the plugin but need not re-show the panel, and the panel was
        // the only thing that used to start the client - so a reload left the
        // plugin loaded and silent. NOT awaited: plugin/panel lifecycle hooks have
        // a 300 ms budget from manifest v5, and resolving the root plus a first
        // heartbeat can exceed that.
        startFromPersisted().then((resumed) => {
            if (!resumed) console.log("exporter: no project remembered yet; open the panel to pick one");
        }).catch((e) => console.warn("exporter: cannot resume polling", e));
    },
    destroy() {
        return new Promise(function (resolve, reject) {
            // The panel's DOM is never unmounted (PanelController.hide just
            // detaches it), so a React effect cleanup cannot be relied on to
            // end the exporter loop. Without this the heartbeat keeps beating
            // after the panel closes, the CLI still reports "connected", and it
            // would enqueue work no panel is there to run.
            stopExporter();
            // Thumbnail object URLs live in the JS context that owns them; the
            // plugin is being torn down, so release them rather than hand the
            // next context dead URLs it would have to notice and re-read.
            forgetThumbnails();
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

