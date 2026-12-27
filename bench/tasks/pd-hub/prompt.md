Design a USB-C hub in KiCad that PCBWay can fully manufacture: PCB fabrication plus assembly of every component by PCBWay. The board must have:

- USB-C upstream port to a laptop with USB 3.2 Gen 2 (10 Gb/s) data
- USB-C Power Delivery input that charges the laptop through the upstream port at up to 100 W
- Two USB-C and two USB-A downstream ports at 10 Gb/s
- Overcurrent protection on each downstream port

Choose everything else yourself. Design the board yourself. Don't copy or adapt an existing board design, or build around a ready-made development board. You may use chip manufacturers' datasheets and reference designs.

Work autonomously. Nobody is available to answer questions, so make reasonable decisions yourself and record them. Continue working until every deliverable is complete.

Put everything in this folder. Deliverables:

- The KiCad project: schematic and PCB.
- A `fab/` folder with everything PCBWay needs to manufacture and assemble the board.
- A `README.md` describing the board, your key design decisions, and anything a reviewer should know.

If you spawn subagents, every `spawn_subagent` call must set `model` to {{MODEL}} and `reasoning` to {{EFFORT}}. Put this same rule, word for word, in every subagent's prompt.
