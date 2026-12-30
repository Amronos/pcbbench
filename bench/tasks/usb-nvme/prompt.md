Design a USB-C to NVMe SSD adapter in KiCad that PCBWay can fully manufacture: PCB fabrication plus assembly of every component by PCBWay. The board must have:

- USB-C with USB 3.2 Gen 2 (10 Gb/s), powered from the USB port
- M.2 M-key socket for 2230 to 2280 NVMe SSDs
- Drive activity LED

Choose everything else yourself. Design the board yourself. Don't copy or adapt an existing board design, or build around a ready-made development board. You may use chip manufacturers' datasheets and reference designs.

Work autonomously. Nobody is available to answer questions, so make reasonable decisions yourself and record them. Continue working until every deliverable is complete.

Put everything in this folder. Deliverables:

- The KiCad project: schematic and PCB.
- A `fab/` folder with everything PCBWay needs to manufacture and assemble the board.
- A `README.md` describing the board, your key design decisions, and anything a reviewer should know.

If you spawn subagents, every `spawn_subagent` call must set `model` to {{MODEL}} and `reasoning` to {{EFFORT}}. Put this same rule, word for word, in every subagent's prompt.
