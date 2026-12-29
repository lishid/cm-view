import {tempView, requireFocus} from "./tempview.js"
import {EditorState, StateField, RangeSet} from "@codemirror/state"
import {Decoration, DecorationSet, EditorView, WidgetType, BlockWrapper, keymap} from "@codemirror/view"
import ist from "ist"

function flush(cm: EditorView) {
  cm.observer.flush()
}

describe("DOM changes", () => {
  it("notices text changes", () => {
    let cm = tempView("foo\nbar")
    cm.domAtPos(1).node.nodeValue = "froo"
    flush(cm)
    ist(cm.state.doc.toString(), "froo\nbar")
  })

  it("handles browser enter behavior", () => {
    let cm = tempView("foo\nbar"), line0 = cm.contentDOM.firstChild!
    line0.appendChild(document.createElement("br"))
    line0.appendChild(document.createElement("br"))
    flush(cm)
    ist(cm.state.doc.toString(), "foo\n\nbar")
  })

  it("supports deleting lines", () => {
    let cm = tempView("1\n2\n3\n4\n5\n6")
    for (let i = 0, lineDOM = cm.contentDOM; i < 4; i++) lineDOM.childNodes[1].remove()
    flush(cm)
    ist(cm.state.doc.toString(), "1\n6")
  })

  it("can deal with large insertions", () => {
    let cm = tempView("okay")
    let node = document.createElement("div")
    node.textContent = "ayayayayayay"
    for (let i = 0, lineDOM = cm.domAtPos(0).node.parentNode!; i < 100; i++) lineDOM.appendChild(node.cloneNode(true))
    flush(cm)
    ist(cm.state.doc.toString(), "okay" + "\nayayayayayay".repeat(100))
  })

  it("properly handles selection for ambiguous backspace", () => {
    let cm = tempView("foo")
    cm.dispatch({selection: {anchor: 2}})
    cm.domAtPos(1).node.nodeValue = "fo"
    cm.inputState.lastKeyCode = 8
    cm.inputState.lastKeyTime = Date.now()
    flush(cm)
    ist(cm.state.selection.main.anchor, 1)
  })

  it("notices text changes at the end of a long document", () => {
    let cm = tempView("foo\nbar\n".repeat(15))
    cm.domAtPos(8*15).node.textContent = "a"
    flush(cm)
    ist(cm.state.doc.toString(), "foo\nbar\n".repeat(15) + "a")
  })

  it("handles replacing a selection with a prefix of itself", () => {
    let cm = tempView("foo\nbar")
    cm.dispatch({selection: {anchor: 0, head: 7}})
    cm.contentDOM.textContent = "f"
    flush(cm)
    ist(cm.state.doc.toString(), "f")
  })

  it("handles replacing a selection with a suffix of itself", () => {
    let cm = tempView("foo\nbar")
    cm.dispatch({selection: {anchor: 0, head: 7}})
    cm.contentDOM.textContent = "r"
    flush(cm)
    ist(cm.state.doc.toString(), "r")
  })

  it("handles replacing a selection with a prefix of itself and something else", () => {
    let cm = tempView("foo\nbar")
    cm.dispatch({selection: {anchor: 0, head: 7}})
    cm.contentDOM.textContent = "fa"
    flush(cm)
    ist(cm.state.doc.toString(), "fa")
  })

  it("handles replacing a selection with a suffix of itself and something else", () => {
    let cm = tempView("foo\nbar")
    cm.dispatch({selection: {anchor: 0, head: 7}})
    cm.contentDOM.textContent = "br"
    flush(cm)
    ist(cm.state.doc.toString(), "br")
  })

  it("handles replacing a selection with new content that shares a prefix and a suffix", () => {
    let cm = tempView("foo\nbar")
    cm.dispatch({selection: {anchor: 1, head: 6}})
    cm.contentDOM.textContent = "fo--ar"
    flush(cm)
    ist(cm.state.doc.toString(), "fo--ar")
  })

  it("handles appending", () => {
    let cm = tempView("foo\nbar")
    cm.dispatch({selection: {anchor: 7}})
    cm.contentDOM.appendChild(document.createElement("div"))
    flush(cm)
    ist(cm.state.doc.toString(), "foo\nbar\n")
  })

  it("handles deleting the first line and the newline after it", () => {
    let cm = tempView("foo\nbar\n\nbaz")
    cm.contentDOM.innerHTML = "bar<div><br></div><div>baz</div>"
    flush(cm)
    ist(cm.state.doc.toString(), "bar\n\nbaz")
  })

  it("handles deleting a line with an empty line after it", () => {
    let cm = tempView("foo\nbar\n\nbaz")
    cm.contentDOM.innerHTML = "<div>foo</div><br><div>baz</div>"
    flush(cm)
    ist(cm.state.doc.toString(), "foo\n\nbaz")
  })

  it("doesn't drop collapsed text", () => {
    let field = StateField.define<DecorationSet>({
      create() { return Decoration.set(Decoration.replace({}).range(1, 3)) },
      update() { return Decoration.none },
      provide: f => EditorView.decorations.from(f)
    })
    let cm = tempView("abcd", [field])
    cm.domAtPos(0).node.textContent = "x"
    flush(cm)
    ist(cm.state.doc.toString(), "xbcd")
  })

  it("preserves text nodes when edited in the middle", () => {
    let cm = tempView("abcd"), text = cm.domAtPos(1).node
    text.textContent = "axxd"
    flush(cm)
    ist(cm.domAtPos(1).node, text)
  })

  it("preserves text nodes when edited at the start", () => {
    let cm = tempView("abcd"), text = cm.domAtPos(1).node
    text.textContent = "xxcd"
    flush(cm)
    ist(cm.domAtPos(1).node, text)
  })

  it("preserves text nodes when edited at the end", () => {
    let cm = tempView("abcd"), text = cm.domAtPos(1).node
    text.textContent = "abxx"
    flush(cm)
    ist(cm.domAtPos(1).node, text)
  })

  it("doesn't insert newlines for block widgets", () => {
    class Widget extends WidgetType {
      toDOM() { return document.createElement("div") }
    }
    let field = StateField.define<DecorationSet>({
      create() { return Decoration.set(Decoration.widget({widget: new Widget }).range(4)) },
      update(v) { return v },
      provide: f => EditorView.decorations.from(f)
    })
    let cm = tempView("abcd", [field])
    cm.contentDOM.firstChild!.appendChild(document.createTextNode("x"))
    flush(cm)
    ist(cm.state.doc.toString(), "abcdx")
  })

  it("correctly handles changes ending on a widget", () => {
    let widget = new class extends WidgetType {
      toDOM() { return document.createElement("strong") }
    }
    let field = StateField.define<DecorationSet>({
      create() { return Decoration.set([Decoration.widget({widget}).range(2),
                                        Decoration.widget({widget}).range(7)]) },
      update(v, tr) { return v.map(tr.changes) },
      provide: f => EditorView.decorations.from(f)
    })
    let cm = tempView("one two thr", [field])
    let wDOM = cm.contentDOM.querySelectorAll("strong")[1]
    cm.domAtPos(6).node.nodeValue = "e"
    wDOM.remove()
    flush(cm)
    ist(cm.state.doc.toString(), "one thr")
  })

  it("calls input handlers", () => {
    let cm = tempView("abc", [EditorView.inputHandler.of((_v, from, to, insert) => {
      cm.dispatch({changes: {from, to, insert: insert.toUpperCase()}})
      return true
    })])
    cm.contentDOM.firstChild!.appendChild(document.createTextNode("d"))
    flush(cm)
    ist(cm.state.doc.toString(), "abcD")
  })

  it("ignores dom-changes in read-only mode", () => {
    let cm = tempView("abc", [EditorState.readOnly.of(true)])
    cm.domAtPos(0).node.nodeValue = "abx"
    flush(cm)
    ist(cm.state.doc.toString(), "abc")
    ist(cm.contentDOM.textContent, "abc")
  })

  it("can handle crlf insertion", () => {
    let cm = tempView("abc")
    let text = cm.domAtPos(1).node
    text.nodeValue = "ab\r\nc"
    getSelection()!.collapse(text, 4)
    flush(cm)
    ist(cm.state.doc.toString(), "ab\nc")
    ist(cm.state.selection.main.head, 3)
  })

  it("works when line breaks are multiple characters", () => {
    let cm = tempView("abc", [EditorState.lineSeparator.of("\r\n")])
    let text = cm.domAtPos(1).node
    text.nodeValue = "ab\r\nc"
    getSelection()!.collapse(text, 4)
    flush(cm)
    ist(cm.state.sliceDoc(), "ab\r\nc")
    ist(cm.state.selection.main.head, 3)
  })

  it("doesn't insert a newline after a block widget", () => {
    let widget = new class extends WidgetType {
      toDOM() { return document.createElement("div") }
    }
    let cm = tempView("\n\n", [EditorView.decorations.of(Decoration.set(Decoration.widget({widget, block: true}).range(0)))])
    let newLine = document.createElement("div")
    newLine.innerHTML = "<br>"
    cm.contentDOM.insertBefore(newLine, cm.contentDOM.childNodes[1])
    flush(cm)
    ist(cm.state.sliceDoc(), "\n\n\n")
  })

  it("can repair attributes on lines", () => {
    let cm = tempView("ab\ncd", [EditorView.decorations.of(Decoration.set(Decoration.line({class: "x"}).range(0)))])
    cm.contentDOM.children[0].classList.remove("x")
    cm.contentDOM.children[1].setAttribute("foo", "foo")
    flush(cm)
    cm.measure()
    ist(cm.contentDOM.children[0].className, "cm-line x")
    ist(cm.contentDOM.children[1].getAttribute("foo"), null)
  })

  it("can repair attributes on marks", () => {
    let cm = tempView("abcd", [EditorView.decorations.of(Decoration.set(Decoration.mark({class: "x"}).range(1, 3)))])
    cm.contentDOM.children[0].children[0].className = "huh"
    flush(cm)
    cm.measure()
    ist(cm.contentDOM.children[0].children[0].className, "x")
  })

  it("handles killing everything after the first line", () => {
    let cm = tempView("a\nb")
    cm.contentDOM.lastChild!.remove()
    flush(cm)
    ist(cm.state.doc.toString(), "a")
  })

  it("preserves newlines at the end of a block wrapper", () => {
    let cm = tempView("a\nb\nc\nd", EditorView.blockWrappers.of(
      RangeSet.of(BlockWrapper.create({tagName: "div"}).range(2, 5))))
    cm.contentDOM.childNodes[1].childNodes[1].appendChild(document.createTextNode("."))
    flush(cm)
    ist(cm.state.doc.toString(), "a\nb\nc.\nd")
  })

  it("doesn't produce newlines at the end of a block wrapper at doc end", () => {
    let cm = tempView("a\nb\nc", EditorView.blockWrappers.of(
      RangeSet.of(BlockWrapper.create({tagName: "div"}).range(2, 5))))
    cm.contentDOM.childNodes[1].childNodes[1].appendChild(document.createTextNode("."))
    flush(cm)
    ist(cm.state.doc.toString(), "a\nb\nc.")
  })

  it("keeps the end of a held selection that the dragged handle leaves", () => {
    let cm = requireFocus(tempView("one two three four")), iState = cm.inputState
    cm.dispatch({selection: {anchor: 4, head: 13}})
    iState.scheduleAndroidSelectionEnd()
    iState.androidSelectionAnchor = 13
    try {
      let text = cm.domAtPos(4).node
      getSelection()!.setBaseAndExtent(text, 10, text, 2)
      flush(cm)
      ist(cm.state.selection.main.anchor, 13)
      ist(cm.state.selection.main.head, 2)
      getSelection()!.setBaseAndExtent(text, 10, text, 16)
      flush(cm)
      ist(cm.state.selection.main.anchor, 13)
      ist(cm.state.selection.main.head, 16)
    } finally {
      iState.endAndroidSelection()
    }
  })

  // Reads browser selections during a hold on 13 that the browser has at
  // browserAnchor. Each read is [anchor, head, expected anchor, expected head].
  function readHeld(browserAnchor: number, head: number, reads: number[][]) {
    let cm = requireFocus(tempView("one two three four")), iState = cm.inputState
    cm.dispatch({selection: {anchor: 13, head}})
    iState.scheduleAndroidSelectionEnd()
    iState.androidSelectionAnchor = 13
    iState.androidSelectionBrowserAnchor = browserAnchor
    try {
      let text = cm.domAtPos(4).node
      for (let [anchor, head, expectedAnchor, expectedHead] of reads) {
        getSelection()!.setBaseAndExtent(text, anchor, text, head)
        flush(cm)
        let {main} = cm.state.selection
        ist(main.anchor + "-" + main.head, expectedAnchor + "-" + expectedHead)
      }
    } finally {
      iState.endAndroidSelection()
    }
  }

  it("keeps a held selection that the browser reverses while the handle moves", () => {
    readHeld(13, 0, [[0, 13, 0, 13], [3, 13, 3, 13], [13, 5, 13, 5]])
  })

  it("keeps the held end when the browser reverses a selection whose other end it misplaced", () => {
    readHeld(10, 2, [[10, 2, 13, 2], [2, 10, 2, 13], [3, 10, 3, 13], [10, 4, 13, 4]])
  })

  it("keeps the held end when the browser reverses a misplaced selection and moves the handle at once", () => {
    readHeld(10, 2, [[10, 2, 13, 2], [3, 10, 3, 13]])
  })

  it("keeps the held end when the handle reaches the end the browser misplaced", () => {
    readHeld(10, 2, [[10, 10, 13, 10], [10, 11, 13, 11]])
  })

  it("keeps the held end when a redraw moves the browser's other end before a reversal", () => {
    readHeld(10, 2, [[7, 2, 13, 2], [2, 7, 2, 13], [3, 7, 3, 13]])
  })

  it("keeps the held end when a redraw moves the browser's other end onto it before a reversal", () => {
    readHeld(10, 2, [[13, 2, 13, 2], [2, 13, 2, 13]])
  })

  it("keeps the held end when the browser's other end reaches it between reads", () => {
    readHeld(10, 2, [[10, 2, 13, 2], [4, 13, 4, 13]])
  })

  it("keeps the held end when a redraw moves the browser's other end as the range reverses", () => {
    readHeld(10, 2, [[2, 13, 2, 13], [4, 13, 4, 13]])
    readHeld(10, 2, [[2, 7, 2, 13], [4, 7, 4, 13], [7, 5, 13, 5]])
  })

  it("keeps a held selection from the document start when the head reads past the viewport", () => {
    let cm = requireFocus(tempView("ab cd\n" + "line\n".repeat(2000), [
      EditorView.contentAttributes.of({style: "overflow: auto"}),
      EditorView.editorAttributes.of({style: "height: 300px"})
    ])), iState = cm.inputState
    cm.dispatch({selection: {anchor: 0, head: 2}})
    cm.scrollDOM.scrollTop = 3000
    cm.measure()
    iState.scheduleAndroidSelectionEnd()
    iState.androidSelectionAnchor = 0
    try {
      let gaps = cm.contentDOM.querySelectorAll(".cm-gap"), gap = gaps[gaps.length - 1]
      let head = cm.docView.posFromDOM(gap, 0)
      getSelection()!.setBaseAndExtent(cm.domAtPos(0).node, 0, gap, 0)
      flush(cm)
      ist(cm.state.selection.main.anchor, 0)
      ist(cm.state.selection.main.head, head)
    } finally {
      iState.endAndroidSelection()
    }
  })

  it("keeps a selection the browser moved when the hold ends", () => {
    let cm = requireFocus(tempView("one two three")), iState = cm.inputState
    cm.dispatch({selection: {anchor: 4, head: 7}})
    iState.scheduleAndroidSelectionEnd()
    iState.androidSelectionNeedsFlush = true
    let text = cm.domAtPos(4).node
    getSelection()!.setBaseAndExtent(text, 4, text, 13)
    iState.endAndroidSelection()
    ist(getSelection()!.focusOffset, 13)
    ist(cm.state.selection.main.head, 13)
  })

  it("keeps a browser selection a redraw read during the hold", () => {
    let cm = requireFocus(tempView("one two three")), iState = cm.inputState
    cm.dispatch({selection: {anchor: 4, head: 7}})
    iState.scheduleAndroidSelectionEnd()
    let text = cm.domAtPos(4).node
    getSelection()!.setBaseAndExtent(text, 4, text, 13)
    cm.docView.updateSelection(true)
    iState.endAndroidSelection()
    ist(getSelection()!.focusOffset, 13)
    ist(cm.state.selection.main.head, 13)
  })

  it("writes the selection when an edit ends the hold", () => {
    let cm = requireFocus(tempView("one two three")), iState = cm.inputState
    cm.dispatch({selection: {anchor: 4, head: 7}})
    iState.scheduleAndroidSelectionEnd()
    let text = cm.domAtPos(4).node
    getSelection()!.collapse(text, 0)
    cm.dispatch({changes: [{from: 4, insert: "**"}, {from: 7, insert: "**"}], selection: {anchor: 6, head: 9}})
    ist(iState.androidSelection, -1)
    let sel = getSelection()!
    ist(cm.posAtDOM(sel.anchorNode!, sel.anchorOffset), 6)
    ist(cm.posAtDOM(sel.focusNode!, sel.focusOffset), 9)
  })

  it("writes a key's selection when the key ends the hold", () => {
    let cm = requireFocus(tempView("one two three", [keymap.of([{key: "ArrowLeft", run: v => {
      v.dispatch({selection: {anchor: v.state.selection.main.from}})
      return true
    }}])])), iState = cm.inputState
    cm.dispatch({selection: {anchor: 4, head: 7}})
    iState.scheduleAndroidSelectionEnd()
    cm.contentDOM.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowLeft", keyCode: 37, bubbles: true, cancelable: true}))
    ist(iState.androidSelection, -1)
    ist(cm.state.selection.main.head, 4)
    let sel = getSelection()!
    ist(sel.isCollapsed)
    ist(cm.posAtDOM(sel.focusNode!, sel.focusOffset), 4)
  })
})
