package io.github.personalautomation.jobpanic

import java.text.Normalizer

// What to do on a form in Chrome, from the answers the laptop prepared (docs/android.md, shared/form-prep.ts). Pure:
// the page comes as a list of its nodes in document order, as Chrome shows them to accessibility; the service acts.

/** A node of the page: its class (android.widget.EditText, RadioButton, CheckBox, Button…), text, hint and state. */
data class Item(
    val cls: String,
    val text: String,
    val hint: String = "",
    val editable: Boolean = false,
    val checkable: Boolean = false,
    val checked: Boolean = false,
    val clickable: Boolean = false,
    /** Its text is the placeholder, the field is empty. */
    val showingHint: Boolean = false,
)

/** A prepared answer: shared/form-prep.ts PreparedField. `answer` a String, a List<String>, a Boolean or null. */
data class Field(val question: String, val type: String, val answer: Any?, val options: List<String> = emptyList(), val required: Boolean = false)

sealed class Action {
    abstract val index: Int
    data class SetText(override val index: Int, val value: String) : Action()
    data class Click(override val index: Int) : Action()
}

/** `done` of `total` answers are on the page now (set here, or there already); `yourself`: the questions left to the user. */
data class Plan(val actions: List<Action>, val done: Int, val total: Int, val yourself: List<String>)

private val MARKS = Regex("\\p{M}+")
private val NOT_WORD = Regex("[^\\p{L}\\p{N}]+")

/** As shared/form-prep.ts `norm`: lower case, no accents, words only. */
fun norm(s: String): String = NOT_WORD.replace(MARKS.replace(Normalizer.normalize(s.lowercase(), Normalizer.Form.NFKD), ""), " ").trim()

private val TEXT_TYPES = setOf("text", "email", "url", "tel", "number", "textarea", "date", "search", "password")
private val CHOICE_TYPES = setOf("radio", "checkbox", "checkboxes", "buttons")

/** The label a node carries: an input's hint (its name, its placeholder), else its text. */
private fun label(i: Item) = norm(if (i.editable) i.hint else i.text.ifEmpty { i.hint })

/** The node is the question's text: the same, or one starting the other (a long question cut, or a label with its hint). */
private fun isQuestion(i: Item, q: String): Boolean {
    val l = label(i)
    if (l.isEmpty() || q.isEmpty()) return false
    val head = q.take(60)
    return l == q || l.startsWith(head) || (l.length >= 12 && q.startsWith(l))
}

/** The option a node is: the same text, else the only one of the options starting with it or held in it (as `pickOption`). */
private fun optionOf(i: Item, options: List<String>): String? {
    val l = norm(i.text.ifEmpty { i.hint })
    if (l.isEmpty()) return null
    options.firstOrNull { norm(it) == l }?.let { return it }
    for (test in listOf<(String) -> Boolean>({ it.startsWith(l) || l.startsWith(it) }, { it.contains(l) || l.contains(it) })) {
        val hits = options.filter { norm(it).isNotEmpty() && test(norm(it)) }
        if (hits.size == 1) return hits[0]
    }
    return null
}

private fun wanted(f: Field): List<String> = when (val a = f.answer) {
    is String -> listOf(a)
    is List<*> -> a.filterIsInstance<String>()
    else -> emptyList()
}

private fun empty(i: Item) = i.showingHint || i.text.isBlank()

/** Most of the form's answered questions are on the page: the form is this page's (not another company's on the same ATS host). */
fun covers(items: List<Item>, fields: List<Field>): Boolean {
    val asked = fields.filter { it.answer != null && it.question.isNotBlank() }
    if (asked.isEmpty()) return false
    val on = asked.count { f -> norm(f.question).let { q -> items.any { isQuestion(it, q) } } }
    return on * 10 >= asked.size * 6
}

/**
 * The actions for the fields, in the page's order: each question found after the one before, its input or options
 * between it and the next question found. A field already filled is left as it is. Lists that open (select,
 * combobox) and files are the user's: Chrome shows their choices in windows of their own.
 */
fun plan(items: List<Item>, fields: List<Field>): Plan {
    val asked = fields.filter { it.answer != null || it.required }
    // Where each question is on the page, in order; -1 not found.
    val anchors = IntArray(asked.size) { -1 }
    var from = 0
    for ((n, f) in asked.withIndex()) {
        val q = norm(f.question)
        val at = (from until items.size).firstOrNull { isQuestion(items[it], q) } ?: continue
        anchors[n] = at
        from = at + 1
    }
    val actions = mutableListOf<Action>()
    val yourself = mutableListOf<String>()
    var done = 0
    for ((n, f) in asked.withIndex()) {
        val at = anchors[n]
        val end = anchors.drop(n + 1).firstOrNull { it >= 0 } ?: items.size
        val answered = if (f.type in TEXT_TYPES) wanted(f).isNotEmpty() else f.answer != null && f.answer != false && (wanted(f).isNotEmpty() || f.answer == true)
        if (at < 0 || !answered || f.type !in TEXT_TYPES + CHOICE_TYPES) {
            if (f.required || answered) yourself += f.question
            continue
        }
        val range = (if (items[at].editable) at else at + 1) until end
        if (f.type in TEXT_TYPES) {
            // Right after its question (a hint between them at most): a question missed on the page must not lend
            // its input to the one before.
            val input = range.take(3).firstOrNull { items[it].editable }
            when {
                input == null -> yourself += f.question
                !empty(items[input]) -> done++
                else -> { actions += Action.SetText(input, wanted(f).first()); done++ }
            }
            continue
        }
        // A single box with no options (a consent): its own node, the question's or the first after it.
        if (f.answer == true) {
            val box = (at until end).firstOrNull { items[it].checkable }
            when {
                box == null -> yourself += f.question
                items[box].checked -> done++
                else -> { actions += Action.Click(box); done++ }
            }
            continue
        }
        val want = wanted(f).mapNotNull { w -> f.options.firstOrNull { norm(it) == norm(w) } ?: w }
        val nodes = range.filter { items[it].checkable || items[it].clickable }
        val found = want.map { w -> nodes.firstOrNull { optionOf(items[it], listOf(w)) == w } }
        if (found.any { it == null }) {
            yourself += f.question
            continue
        }
        for (i in found.filterNotNull()) if (!(items[i].checkable && items[i].checked)) actions += Action.Click(i)
        done++
    }
    return Plan(actions, done, asked.count { it.answer != null && it.answer != false }, yourself)
}
