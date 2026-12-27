// SPDX-License-Identifier: MIT
/* module
 * env: all
 * callMode: legacy
 */

type Edge = readonly [unknown, unknown];

function collectNodes(edges: Edge[]): unknown[] {
    const nodes: unknown[] = [];
    for (let i = 0, count = edges.length; i < count; i++) {
        const edge = edges[i];
        // Keep the original indexOf identity and re-read a new endpoint.
        if (nodes.indexOf(edge[0]) < 0) nodes.push(edge[0]);
        if (nodes.indexOf(edge[1]) < 0) nodes.push(edge[1]);
    }
    return nodes;
}

function topoSort(edges: any[]): any[] {
    const nodes = collectNodes(edges);
    const visited: Record<number, true | undefined> = {};
    const count = nodes.length;
    const ordered = new Array<unknown>(count);
    let write = count;

    function visit(node: unknown, index: number, path: unknown[]): void {
        if (path.indexOf(node) >= 0) {
            throw new Error('Cyclic dependency: ' + JSON.stringify(node));
        }
        if (visited[index]) return;
        visited[index] = true;

        const outgoing = edges.filter(function (edge: Edge) { return edge[0] === node; });
        let next = outgoing.length;
        if (next) {
            // Use concat's original spreading semantics for array endpoints.
            const extended = path.concat(node);
            while (next) {
                const child = outgoing[--next][1];
                visit(child, nodes.indexOf(child), extended);
            }
        }
        ordered[--write] = node;
    }

    // Fill backwards from DFS postorder to preserve unconstrained tie order.
    for (let i = count - 1; i >= 0; i--) {
        if (!visited[i]) visit(nodes[i], i, []);
    }
    return ordered;
}

export = topoSort;
