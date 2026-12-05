// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {State} from "../../src/State.sol";
import {WardRenderer} from "../../src/WardRenderer.sol";

/// forge script scripts/forge/Deploy.s.sol --rpc-url $RPC --broadcast
/// env: PAYEE (the fee recipient), OWNER (required, no default)
/// `App`, the document contract, is deployed by DeployApp.s.sol; `make deploy` runs both, in name order.
contract Deploy is Script {
    function run() external {
        address payee = vm.envAddress("PAYEE");
        // Required rather than defaulted, as in DeployApp.s.sol: `vm.envOr("OWNER", msg.sender)` is read
        // before `vm.startBroadcast()`, so it resolves to Foundry's DEFAULT_SENDER and not to the
        // broadcaster, and an unset OWNER handed State to an address nobody holds.
        address owner = vm.envAddress("OWNER");

        vm.startBroadcast();
        WardRenderer renderer = new WardRenderer();
        State state = new State(payee, owner);
        vm.stopBroadcast();

        // `setRenderer` is owner-only, so it is sent by OWNER, which is the deployer only when the
        // caller makes it so. On the dev chain `mk/30-onchain.mk` sets OWNER to anvil's second
        // account, rehearsing the split between the key that deploys and the one that owns.
        vm.startBroadcast(owner);
        state.setRenderer(address(renderer));
        vm.stopBroadcast();

        console.log("WardRenderer", address(renderer));
        console.log("State       ", address(state));
    }
}
