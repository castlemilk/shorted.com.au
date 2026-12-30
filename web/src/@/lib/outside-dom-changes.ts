/**
 * Lets React go on when something else has changed the page's text.
 *
 * Browser translation puts each piece of text into a <font> of its own and takes ours out of the
 * page. React still holds the piece it drew, and the next time it moves or removes something
 * there the browser throws ("The node to be removed is not a child of this node"), which takes
 * the whole page down. https://github.com/facebook/react/issues/11538
 *
 * A node that has moved is taken from where it is now, and one that is gone is taken as removed.
 * For a page that nobody else has changed, both calls do what they always did.
 */
export function tolerateOutsideDomChanges(node: Node = Node.prototype): void {
  // Each is called with its own `this` below.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const { removeChild, insertBefore } = node;

  node.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child && child.parentNode !== this) {
      // Wrapped where it stood, as extensions do: it goes, and its wrapper stays.
      if (child.parentNode && this.contains(child)) {
        removeChild.call(child.parentNode, child);
      }
      return child;
    }
    return removeChild.call(this, child) as T;
  };

  node.insertBefore = function <T extends Node>(this: Node, added: T, before: Node | null): T {
    let place = before;
    if (place && place.parentNode !== this) {
      while (place && place.parentNode !== this) place = place.parentNode;
      // Gone altogether: last is the nearest place there is.
    }
    return insertBefore.call(this, added, place) as T;
  };
}
