// -*- js-indent-level:4 -*-

/* for eslint */
/*global $ d3 */

"use strict"

import { load_css } from "/assets/r2lab/load-css.js"
load_css("/assets/r2lab/livecolumns.css")

import { Sidecar } from "/assets/r2lab/sidecar.js"
import { same_value } from "/assets/r2lab/same-value.js"
import { static_value, is_unavailable, unavailable_details } from "/assets/r2lab/node-static.js"


//
// this code is the common ground for both livetable and livehardware
//
// sidecar_url global variable is defined in template sidecar-url.js
// from sidecar_url as defined in settings.py
//

////////// configurable
export let livecolumns_options = {

  nb_nodes: 37,

  debug: false,
//  debug: true,
}

function livecolumns_debug(...args) {
  if (livecolumns_options.debug)
    console.log(...args)
}


////////////////////
// quick'n dirty helper to create <span> tags inside the <td>
// d3 should allow us to do that more nicely but I could not figure it out yet
export function span_html(text, cls) {
  let attr = cls ? ` class='${cls}'` : ""
  return `<span${attr}>${text}</span>`
}

//////////////////////////////
// nodes are dynamic
// their table row and cells get created through d3's enter mechanism
export class LiveColumnsNode {


  constructor(id) {
    this.id = id
  }


  // node_info is a dict coming through socket.io in JSON
  // simply copy the fields present in this dict in the local object
  // for further usage in animate_changes
  // don't bother if no change is detected
  update_from_news(node_info) {
    let modified = false
    for (let prop in node_info) {
      if (!same_value(node_info[prop], this[prop])) {
        this[prop] = node_info[prop]
        modified = true
        livecolumns_debug(`node_info[${prop}] = ${node_info[prop]}`)
      }
    }

    if (!modified) {
      // livecolumns_debug(`no change on ${node_info.id} - exiting`)
      return
    } else {
      livecolumns_debug(`id = ${node_info.id} ->`, node_info)
    }

    // this must be implemented for each view, and adjust this.cells_data
    this.compute_cells_data()
    livecolumns_debug(`after update_from_news on id=${node_info.id} -> `,
      this.cells_data)
  }


  cell_available() {
    if (is_unavailable(this)) {
      const details = unavailable_details(this)
      return [span_html('', 'fa fa-ban'), 'error',
        details ? `unavailable: ${details}` : 'unavailable']
    }
    return [span_html('', 'fa fa-check'), 'ok', 'node is OK for exps']
  }


  cell_on_off() {
    return (this.cmc_on_off == 'fail') ? ['N/A', 'error', 'unavailable - DO NOT USE']
      : this.cmc_on_off == 'on' ? [span_html('', 'fa fa-toggle-on'), 'ok', 'ON']
        : [span_html('', 'fa fa-toggle-off'), 'ko', 'OFF']
  }

  cell_data_interface() {
    // the 'data_interface' item of the static data
    // it can be
    // true: answer is yes
    // false: answer is no
    // undefined: answer is no
    if (!static_value(this, 'data_interface')) {
      return [span_html('', 'far fa-hdd'), 'no-data', 'no data interface']
    } else {
      return [span_html('', 'fas fa-grip-lines'), '', 'data interface available']
    }
  }


  cell_sdr(mention_duplexer) {
    let alt_text = ""
    alt_text += (this.gnuradio_release)
      ? `gnuradio_release = ${this.gnuradio_release}`
      : `no gnuradio installed`
    let text = static_value(this, 'usrp_type') || '-'
    const duplexer = static_value(this, 'usrp_duplexer')
    if (mention_duplexer && duplexer)
      text += `/${duplexer}`
    text += ' '
    text += (this.usrp_on_off == 'on')
      ? span_html('', 'fa fa-toggle-on')
      : span_html('', 'fa fa-toggle-off')
    let cell = `<span title="${alt_text}">${text}</span>`
    let klass = (this.usrp_on_off == 'on') ? 'ok'
      : (this.usrp_on_off == 'off') ? 'ko' : 'error'
    return [cell, klass]
  }


  // used to define which entries are worth being kept
  // when changing the filter mode - like clicking the header area
  // may be redefined on subclasses if needed
  is_filtered(filter) {
    // availability is not a flat key any more
    if (filter == 'available')
      return !is_unavailable(this)
    // this is for filtering on one specific column
    if (filter in this) {
      const value = this[filter]
      return (value.search('on') >= 0) || (value.search('ok') >= 0)
    }
    // otherwise, the hard-wired filters are
    switch (filter) {
      // show all
      case 'all':
        return 'true'
      // another interesting filter is to
      // show the ones that are ON and not marked unavailable
      case 'alive':
        return (this.cmc_on_off == 'on'
          || this.usrp_on_off == 'on'
          || this.control_ping == 'on'
          || this.control_ssh == 'on')
          && !is_unavailable(this)
      // experimental - the idea is to start from nothing
      // and add nodes one by one from the map
      default:
        return false
    }
  }


  set_display(display) {
    let selector = `tbody.livecolumns_body #row${this.id}`
    for (let element of document.querySelectorAll(selector))
      element.style.display = display ? "table-row" : "none"
  }


}

//////////////////////////////
// the base class for both LiveHardware and LiveTable
export class LiveColumns {


  constructor() {
    this.nodes = []
    /* filter_mode can also be
       'alive' (anythong is turned on)
       or the name of a column
    */
    this.filter_mode = 'all'
  }


  init() {
    let headers = this.init_table()
    // needs to be written
    this.init_headers(headers)
    // needs to be written
    this.init_nodes()
    this.init_sidecar()
    // re-trigger tooltip behaviour
    // xxx should probably be limited to our own scope
    $('[data-toggle="tooltip"]').tooltip()
  }


  init_table() {
    let containers = d3.selectAll(`#${this.domid}`)
    containers.append('thead').attr('class', 'livecolumns_header')
    containers.append('tbody').attr('class', 'livecolumns_body')
    containers.append('tfoot').attr('class', 'livecolumns_header')

    let self = this
    let headers = d3.selectAll('.livecolumns_header')
      .append('tr')
      .attr('class', 'unfiltered')
      .on('click', () => self.toggle_filter_mode())

    return headers
  }


  // the nodes array has no entry for empty slots, so no direct indexing
  locate_node_by_id(id) {
    return this.nodes.find(node => node.id == id)
  }


  set_filter_mode(filter_mode) {
    this.filter_mode = filter_mode
    this.display_nodes()
    // show that the display is being filtered
    for (let element of document.querySelectorAll(".livecolumns_header tr")) {
      if (filter_mode == 'all')
        element.classList.add("unfiltered")
      else
        element.classList.remove("unfiltered")
    }
  }


  toggle_filter_mode() {
    this.set_filter_mode((this.filter_mode == 'all') ? 'alive' : 'all')
  }


  display_nodes() {
    for (let node of this.nodes) {
      node.set_display(node.is_filtered(this.filter_mode))
    }
  }


  // this code uses d3 nested selections
  // I had to tweak it when adopting d3-v4 as per
  // http://stackoverflow.com/questions/39861603/d3-js-v4-nested-selections
  // not that I have understood the bottom of it, but it works again..
  animate_changes(/*nodes_info*/) {
    livecolumns_debug("animate_changes")
    let tbody = d3.select("tbody.livecolumns_body")
    // row update selection
    let rows = tbody.selectAll('tr')
      .data(this.nodes, LiveColumns.get_node_id)
    ////////// create rows as needed
    let rowsenter = rows.enter()
      .append('tr')
      .attr('id', function (node) { return 'row' + node.id })

    // the magic here is to pass rowsenter to the merge method
    // instead of rows
    let cells =
      rows.merge(rowsenter)
        .selectAll('td')
        .data(LiveColumns.get_node_data)

    cells
      .enter()
      .append('td')
      .merge(cells)
      // the tooltips of the elements that .html() is about to replace must
      // go first: if one is showing, its element vanishes without 'hide'
      // ever happening and the popup stays in the page, piling up
      .each(function () {
        $(this).find('[data-toggle="tooltip"]').tooltip('dispose')
      })
      .html(LiveColumns.get_html)
      .attr('class', LiveColumns.get_class)
      .attr('data-toggle', 'tooltip')
      .attr('title', '')
      .attr('data-original-title', LiveColumns.get_tooltip)
      .each(function (d, i) {
        // attach a click event on the first column only
        if (i == 0) {
          $(this).click(function () {
            $(this).parent().attr('style', 'display:none')
          })
        }
        $(this).find('[data-toggle="tooltip"]').tooltip()
      })
  }

  // related helpers
  static get_node_id(node) { return node.id }
  static get_node_data(node) { return node.cells_data }
  // the data associated to a given cell can be either 
  // (*) a couple (html + class)
  // (*) a triple (html + class + tooltip)
  // rewriting info should happen in update_from_news
  static get_html(tuple) { return (tuple === undefined) ? 'n/a' : tuple[0] }
  static get_class(tuple) { return (tuple === undefined) ? '' : tuple[1] }
  static get_tooltip(triple) { return (triple === undefined) ? '' : (triple[2] === undefined) ? '' : triple[2] }


  ////////// socket.io business
  nodes_callback(infos) {
    let livecolumns = this
    infos.forEach(function (node_info) {
      let id = node_info['id']
      let node = livecolumns.locate_node_by_id(id)
      if (node != undefined)
        node.update_from_news(node_info)
      else
        console.log(`livecolumns: could not locate node id ${id} - ignored`)
    })
    this.animate_changes(infos)
    // animate_changes messes with tooltips
    $('[data-toggle="tooltip"]').tooltip()
  }

  init_sidecar() {
    let callbacks_map = {
      nodes: (infos) => this.nodes_callback(infos),
    }
    let categories = ['nodes']
    // this actually is a singleton
    this.sidecar = Sidecar()
    this.sidecar.register_callbacks_map(callbacks_map)
    this.sidecar.register_categories(categories)
    this.sidecar.open()
  }

}
