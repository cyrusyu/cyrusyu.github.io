/**
 * Projects shown on the Projects mountain, in display order. Each one is a card in the
 * sliding row, with its photos as a stack that opens into a spread of every photo.
 *
 * @typedef {Object} ProjectImage
 * @property {string} src
 * @property {number} w          Pixel width, so the spread can lay photos out before they load.
 * @property {number} h          Pixel height.
 * @property {string} caption    Short label shown under the photo in the spread.
 * @property {string} alt        Describes the photo for screen readers.
 * @property {string} [still]    For an animated image: its first frame, shown instead when the
 *                               visitor prefers reduced motion.
 * @property {string} [video]    A video (MP4) to play in place of the image; `src` is its poster.
 *
 * @typedef {Object} ProjectLink
 * @property {string} label
 * @property {string} href
 *
 * @typedef {Object} Project
 * @property {string} id          Unique, URL-safe id; also the folder under assets/projects/
 *                                and the #project-<id> deep link.
 * @property {string} title
 * @property {string} summary     One line under the title.
 * @property {string[]} [tags]
 * @property {string} description Plain text. Blank lines split paragraphs.
 * @property {ProjectImage[]} images  The first image is the top of the stack. If it's a video, it plays on the card instead.
 * @property {ProjectLink[]} [links]  Buttons: under the video on a card that has one, otherwise under the text.
 * @property {{ module: "robot-arm", model: string } | { module: "part", alt: string }} [interactive]
 *                                A live 3D model in place of the photo stack (the photos open from a button
 *                                instead). A "part" is assets/projects/<id>/model.bin, moved by js/parts/scenes.js.
 */

/**
 * [file name without .webp, width, height, caption, alt, options?] â†’ ProjectImage. Options:
 *  - animated: a GIF converted to animated WebP, with a "-still" twin (its first frame);
 *  - video: plays <file>.mp4, with <file>.webp as its poster.
 */
const photos = (id, list) =>
  list.map(([file, w, h, caption, alt, { animated = false, video = false } = {}]) => ({
    src: `assets/projects/${id}/${file}.webp`,
    w,
    h,
    caption,
    alt,
    ...(animated && { still: `assets/projects/${id}/${file}-still.webp` }),
    ...(video && { video: `assets/projects/${id}/${file}.mp4` }),
  }));

/** @type {Project[]} */
export const projects = [
  {
    id: "robot-arm",
    title: "4-DOF robotic arm",
    summary: "A pick-and-place arm that sorts what its camera sees.",
    tags: ["Robotics", "Inverse kinematics", "Computer vision"],
    description:
      "Four axes (base, shoulder, elbow and wrist), each driven directly by a servo, with a worm-gear claw on the end. A webcam over the mat runs a YOLO model I trained to identify objects, and the arm sorts them between the pickup and dropoff areas.\n\n" +
      "I designed it in CAD from modular parts that are quick to assemble and replace, and used topology optimization and FEA to take material and weight out of the load-bearing members. I mapped the workspace with inverse kinematics simulations in MATLAB, and wrote the pick-and-sort routines in C++ in the Arduino IDE.",
    interactive: { module: "robot-arm", model: "assets/projects/robot-arm/robot-arm.glb" },
    images: photos("robot-arm", [
      ["00-in-the-lab", 1200, 1600, "In the lab", "The arm on its mat in the lab, with an egg, a coin tube and a Benchy on green platforms, and the YOLO camera view on a laptop behind it"],
      ["00-demo", 360, 640, "Sorting demo", "Video of the arm picking up objects and sorting them across the mat while the YOLO feed runs on a laptop", { video: true }],
      ["00-yolo-detection", 505, 296, "YOLO detection", "Screen recording of the YOLO model boxing and labelling an egg, a Benchy and a coin roll in a live camera feed", { animated: true }],
      ["01-workcell", 824, 519, "Work cell", "Render of the arm on its mat, with blocks in the pickup and dropoff areas and the camera post"],
      ["02-pick-and-place", 425, 218, "Pickup and dropoff areas", "Top view of the mat with the dropoff area outlined in red and the pickup area in green"],
      ["03-arm", 204, 220, "The arm", "Render of the arm and its claw"],
      ["04-workspace", 224, 210, "Reachable workspace", "MATLAB plot of every position the arm's tip can reach"],
    ]),
  },
  {
    id: "battery-pack",
    title: "Battery Workforce Challenge pack",
    summary: "An eleven-module EV battery pack, from cell to competition.",
    tags: ["EV batteries", "SolidWorks", "HV testing"],
    description:
      "Eleven 10s26p modules of 21700 cells, in series. In each module the cells are ultrasonically wire-bonded to aluminum busbars with cell-level fusing, and sit on thermal interface material over a cold plate.\n\n" +
      "Flexible HV busbars join the modules, so any one of them can come out for repair. A BDU and a BMS control the pack, and a cold plate and reservoir loop cools it.\n\n" +
      "We designed it in SolidWorks and kept the documentation in PDM and SharePoint. I worked with Stellantis, Hesse Mechatronics, Samsung and Dana to fit their parts in and set up validation tests. At competition we tested the BDU for continuity, insulation resistance and HV switching.",
    interactive: { module: "part", alt: "3D model of a battery module, exploded: base plate, cell holders, rows of cells, black case, aluminum busbars, blue cover and bolts" },
    images: photos("battery-pack", [
      ["01-module-in-hand", 208, 243, "A finished module", "Cyrus holding a finished battery module at competition"],
      ["02-competition-testing", 529, 358, "Testing at competition", "The team testing the pack at the Battery Innovation Center"],
      ["03-bench-test", 269, 243, "Bench test", "Power supplies wired into a module on the test bench"],
      ["04-module-exploded", 358, 379, "Module, exploded", "Exploded CAD view of a module: cover, cold plate, cells and base"],
      ["05-module-cold-plate", 355, 190, "Aluminum busbar", "Top view of a module's aluminum busbar"],
      ["06-pack-cad", 458, 378, "Pack layout", "CAD of the full pack in its enclosure"],
      ["07-pack-top", 328, 180, "Pack, top view", "Top view of the pack enclosure"],
      ["08-pack-modules", 356, 142, "Cold plates", "Module cold plates laid out in the pack"],
    ]),
  },
  {
    id: "toilet-roll-holder",
    title: "Hook-on toilet-roll holder",
    summary: "A two-part printed holder, and a paper on why the lightest shape pulls harder on its screws.",
    tags: ["3D printing", "Topology optimization", "FEA"],
    description:
      "A small cleat screws to the wall. The holder goes on flat, 6.5 mm above its final height, then drops so its hook wedges behind the cleat, which lets it fit under a counter ledge. Both parts are designed for carbon-fibre PETG and print on their sides without supports.\n\n" +
      "Topology optimization took 22% off the holder's volume, but in simulation it raised the pull on the top screw by 23% under a 100 N push at the tip. The removed block had been bracing the holder against the wall below the screws. The final shape keeps that block at full depth, which brings the screw load back down and still saves 5%.\n\n" +
      "The paper covers the method, a check in a second solver, and the limits. The results are simulated; the holder hasn't been load tested.",
    images: photos("toilet-roll-holder", [
      ["00-montage", 1280, 720, "Print to wall", "Animation of the holder being printed, hooked onto its wall cleat, loaded at the tip and fitted with a roll", { video: true }],
      ["00-with-a-roll", 768, 1024, "In use", "Photo of the printed holder on the side of a wooden cabinet, under a granite counter, with a toilet roll on it"],
      ["00-on-the-cabinet", 768, 1024, "Installed", "Photo of the dark grey printed holder on the side of a wooden cabinet, without a roll"],
      ["01-two-parts", 1280, 720, "Cleat and holder", "Render of the grey wall cleat on a wooden board with two screws, and the holder beside it"],
      ["02-hook", 1280, 720, "How it hooks on", "Cutaway render of the holder's hook behind the lip of the wall cleat, with a magnified view"],
      ["03-stress", 1280, 720, "Simulated stress", "Simulated stress in the holder under a 100 newton push at the tip, highest along the arm"],
      ["04-print-bed", 1280, 720, "Printing", "Render of both parts on their sides on the bed of a 3D printer"],
    ]),
    links: [{ label: "Research paper", href: "assets/projects/toilet-roll-holder/Cyrus-Yu-Anchor-Loads-Paper.pdf" }],
  },
  {
    id: "mx5",
    title: "1990 Mazda MX-5",
    summary: "Keeping a 1990 roadster on the road, one system at a time.",
    tags: ["Automotive", "Repair", "3D printing"],
    description:
      "A 1990 MX-5 I'm restoring and repairing myself. On the outside: paint repair, a ceramic coat, restored trim plastics and LED headlights, plus a headlight bracket and cup holder I designed and printed in carbon-fibre PETG.\n\n" +
      "Under the hood: a coolant flush, new clutch hydraulics, brakes, wheels, belts and a battery.",
    images: photos("mx5", [
      ["00-start-up", 360, 360, "The MX-5", "The white MX-5 in an alley with its hood open", { animated: true }],
      ["01-headlights", 395, 168, "LED headlights", "The white MX-5 at night with its pop-up LED headlights on"],
      ["02-engine-bay", 396, 262, "Engine bay", "The cleaned-up engine bay"],
      ["03-interior", 150, 167, "Interior", "Interior with the restored grey seats"],
      ["04-cooling", 150, 265, "Coolant flush", "Steam rising from the engine bay during the coolant flush"],
    ]),
  },
  {
    id: "car-drone",
    title: "Car-drone",
    summary: "A quadcopter that lands and drives away.",
    tags: ["Drones", "Gearing", "3D printing"],
    description:
      "The same four motors fly it and drive it. On the ground, gear reductions and bevel gears send their torque to the wheels, and it steers by skid steering.\n\n" +
      "An FPV camera streams live video to the controller, and a rudder attachment lets it run on water.\n\n" +
      "I sourced and wired the electronics, and modelled and 3D printed the frame.",
    images: photos("car-drone", [
      ["01-drone", 383, 290, "Assembled", "The car-drone with red arms and yellow propellers"],
      ["02-top", 346, 289, "Top view", "Top view of the car-drone"],
      ["03-cad-parts", 896, 274, "CAD parts", "CAD layout of the frame, arms and gear train"],
    ]),
  },
  {
    id: "propwash-study",
    title: "Quadcopter propwash study",
    summary: "Making a drone's downwash visible with incense smoke.",
    tags: ["Aerodynamics", "Testing", "3D printing"],
    description:
      "A 3D-printed frame holds a quadcopter fixed above a ground surface, and incense smoke traces the air moving through its propellers. I ran controlled throttle tests and recorded the flow.\n\n" +
      "The smoke showed downwash forming and spreading into radial outwash along the ground (ground effect), along with recirculation and vortex ring state. I compared the results with published CFD research.\n\n" +
      "I designed and assembled the frame and the smoke setup.",
    images: photos("propwash-study", [
      ["00-smoke-test", 960, 540, "Smoke test", "Incense smoke pulled down through the quadcopter's propellers in its test frame", { animated: true }],
      ["01-test-rig", 516, 685, "Test rig", "The quadcopter in its frame under the arm, with incense cones above"],
      ["02-frame", 435, 276, "Frame, exploded", "Exploded view of the frame, legs and bases"],
      ["03-parts", 450, 452, "Parts list", "Table of the rig's parts: frame, legs, bases, incense adaptor and cones, arm, drone, thread and recorder"],
    ]),
  },
  {
    id: "cannon",
    title: "Desk cannon",
    summary: "A working miniature cannon, machined by hand.",
    tags: ["Machining", "SolidWorks"],
    description:
      "Free-spinning wheels and a working bore: with a pinch of gunpowder it fires a small projectile over 30 feet.\n\n" +
      "I sketched it freehand and modelled it in SolidWorks, then machined the parts on a manual lathe and mill with a drill press, taps and dies. It was belt-sanded and buffed to finish.",
    images: photos("cannon", [
      ["01-machined", 414, 180, "Finished", "The finished steel cannon, polished"],
      ["02-cad", 337, 191, "CAD", "SolidWorks model of the cannon"],
    ]),
  },
  {
    id: "frosting-printer",
    title: "Frosting printer",
    summary: "A three-axis gantry that decorates cookies.",
    tags: ["Robotics", "ROBOTC", "VEX IQ"],
    description:
      "It switches between manual control and automatic designs, picked by recognising which cookie platform is loaded. An ultrasonic sensor stops it if anything unexpected enters the work area.\n\n" +
      "It runs on VEX IQ, programmed in ROBOTC. Parts were designed in SolidWorks, then 3D printed, laser cut or built from TETRIX components.",
    images: photos("frosting-printer", [
      ["01-front", 332, 341, "Front, labelled", "Front of the frosting printer with labelled sensors and conveyor"],
      ["02-gantry", 380, 354, "Gantry", "The gantry and drive chain"],
      ["03-dispenser", 351, 355, "Dispenser", "The syringe dispenser with its worm and spur gears labelled"],
    ]),
  },
  {
    id: "hangboard",
    title: "Portable hangboard",
    summary: "A printed climbing hangboard that holds over 40 kg per grip.",
    tags: ["3D printing", "Annealing"],
    description:
      "Crimp edges for finger training, with triangular infill underneath. It hooks over a pull-up bar or a dumbbell handle with no fasteners.\n\n" +
      "I printed it in PLA and annealed it, and it holds over 40 kg per grip without failing.",
    interactive: { module: "part", alt: "3D model of the hangboard above a pull-up bar: a black printed hook over two stepped finger slots" },
    images: photos("hangboard", [
      ["01-pull-up-bar", 351, 198, "On a pull-up bar", "Hangboard hooked over a doorway pull-up bar"],
      ["02-dumbbell", 242, 261, "On a dumbbell", "Hangboard lifting a dumbbell in one hand"],
      ["03-printing", 227, 197, "Printing", "The hangboard printing on the Ender 3"],
      ["04-slicer", 216, 202, "Infill", "Slicer preview showing the triangular infill"],
    ]),
  },
  {
    id: "rc-car",
    title: "Scrap-parts RC car",
    summary: "An RC car built from spare electronics and driven from a phone.",
    tags: ["ESP32", "Embedded", "Steering"],
    description:
      "An ESP32 drives two TT motors through an L298N driver with smoothed PWM ramping, and a front servo steers through an Ackermann linkage.\n\n" +
      "It's controlled wirelessly from a phone, through a custom layout in the Dabble app.",
    images: photos("rc-car", [
      ["01-chassis", 379, 321, "Chassis", "The RC car's wooden chassis with the ESP32, driver and battery"],
      ["02-steering", 213, 318, "Steering", "The front servo and steering linkage"],
    ]),
  },
  {
    id: "keychain",
    title: "Machined keychain",
    summary: "A small mechanical keychain, turned and milled from metal.",
    tags: ["Machining", "SolidWorks"],
    description:
      "Two side plates, clamped by three screws around a gear.\n\n" +
      "I designed it in SolidWorks, machined the parts on a manual lathe, mill and drill press, then sanded and buffed them.",
    interactive: { module: "part", alt: "3D model of the keychain hanging from a peg by its ring: a steel barrel, two aluminum plates with three black screws, and a purple gear" },
    images: photos("keychain", [
      ["01-machined", 174, 242, "Finished", "The finished keychain on its ring"],
      ["02-render", 269, 209, "Render", "Render of the keychain"],
      ["03-exploded", 322, 211, "Exploded", "Exploded view of the keychain's plates, screws and gear"],
    ]),
  },
  {
    id: "key-fob",
    title: "Phone-mounted key fob",
    summary: "A snap-fit case that sticks a key fob to the back of a phone.",
    tags: ["3D printing", "Snap fits"],
    description:
      "A compact PLA holder for a MagSafe puck and an AirTag key fob. The two halves snap together with no screws.",
    interactive: { module: "part", alt: "3D model of the round case closed on the back of a phone" },
    images: photos("key-fob", [
      ["01-open", 223, 177, "Open", "The case open on the back of a phone, showing the fob inside"],
      ["02-closed", 227, 177, "Closed", "The case closed on the back of a phone"],
      ["03-cad", 292, 220, "CAD", "CAD of the case on a phone"],
    ]),
  },
  {
    id: "floodlight-mount",
    title: "Floodlight mount",
    summary: "A printed housing that puts up a camera floodlight without drilling.",
    tags: ["3D printing"],
    description:
      "Made for a Blink Outdoor 4 floodlight. The light mounts straight into it, and the housing attaches to existing structures with no fasteners or anchors.",
    interactive: { module: "part", alt: "3D model of the floodlight, its mounting plate and the white printed housing lined up in front of a wall with an old light on it" },
    images: photos("floodlight-mount", [
      ["01-installed", 218, 194, "Installed", "The floodlight installed in its printed housing"],
      ["02-slicer", 334, 204, "Slicer", "Slicer preview of the housing"],
    ]),
  },
  {
    id: "pc-test-bench",
    title: "Micro-ATX test bench",
    summary: "A working PC from junkyard parts, on a printed open frame.",
    tags: ["3D printing", "Hardware"],
    description: "Scrap PC parts pulled from a junkyard, mounted on an open micro-ATX frame I designed and printed.",
    interactive: { module: "part", alt: "3D model of the test bench taken apart: the printed frame, power supply, motherboard, processor, cooler and memory hang above each other in order" },
    images: photos("pc-test-bench", [
      ["01-built", 324, 242, "Built", "The assembled PC on its test bench"],
      ["02-frame", 207, 194, "Frame", "The empty printed frame"],
    ]),
  },
  {
    id: "gravity-car",
    title: "Gravity car",
    summary: "A four-wheel-drive car powered by a falling 1 kg weight.",
    tags: ["Mechanisms"],
    description:
      "Mechanical advantage turns the falling weight's potential energy into torque, driving all four wheels.",
    images: photos("gravity-car", [["01-car", 214, 302, "The car", "The gravity car with its tall aluminum tower and red wheels"]]),
  },
  {
    id: "dynamometer",
    title: "Rope-brake dynamometer",
    summary: "A test rig for measuring a small motor's torque.",
    tags: ["Testing", "Mechanisms"],
    description: "A rope brake loads a TT motor, so its torque can be measured at different speeds.",
    images: photos("dynamometer", [["01-rig", 228, 302, "The rig", "The dynamometer rig with numbered parts"]]),
  },
];
