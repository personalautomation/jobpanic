package io.github.personalautomation.jobpanic

import org.junit.Assert.assertEquals
import org.junit.Test

class FillerTest {
    private fun label(t: String) = Item("android.view.View", t)
    private fun input(hint: String = "", text: String = "", showingHint: Boolean = false) =
        Item("android.widget.EditText", text, hint, editable = true, clickable = true, showingHint = showingHint)
    private fun radio(t: String, checked: Boolean = false) = Item("android.widget.RadioButton", t, checkable = true, checked = checked, clickable = true)
    private fun box(t: String, checked: Boolean = false) = Item("android.widget.CheckBox", t, checkable = true, checked = checked, clickable = true)
    private fun button(t: String) = Item("android.widget.Button", t, clickable = true)

    // As an Ashby form: a label, then its input or options.
    private val page = listOf(
        label("Name*"), input(text = "Type here...", showingHint = true),
        label("Email*"), input(text = "hello@example.com...", showingHint = true),
        label("Resume*"), button("Upload File"),
        label("This role is for an Independent Contractor. Please confirm that you are comfortable with that."), button("Yes"), button("No"),
        label("What is your current notice period?"), box("Less than one month"), box("1 month"), box("2 months"),
        label("Which of the following best describes your professional experience?"), radio("Card issuing"), radio("Other payments experience"),
        label("Which areas?"), Item("android.widget.Spinner", "Select...", clickable = true),
        label("Already answered"), input(text = "mine"),
        label("Consent"), box("I agree to the privacy policy", checked = true),
    )

    private val fields = listOf(
        Field("Name", "text", "Ilia"),
        Field("Email", "email", "a@b.c"),
        Field("Resume", "file", null, required = true),
        Field("This role is for an Independent Contractor. Please confirm that you are comfortable with that", "buttons", "Yes", listOf("Yes", "No")),
        Field("What is your current notice period?", "checkboxes", listOf("Less than one month"), listOf("Less than one month", "1 month", "2 months")),
        Field("Which of the following best describes your professional experience?", "radio", "Other payments experience", listOf("Card issuing", "Other payments experience")),
        Field("Which areas?", "combobox", "Payments", required = true),
        Field("Already answered", "text", "something"),
        Field("Consent", "checkbox", true),
        Field("Not on this page at all", "text", "x"),
    )

    @Test
    fun fillsTextChoicesAndLeavesListsToTheUser() {
        val p = plan(page, fields)
        assertEquals(
            listOf(Action.SetText(1, "Ilia"), Action.SetText(3, "a@b.c"), Action.Click(7), Action.Click(10), Action.Click(15)),
            p.actions,
        )
        // Name, email, contractor, notice, experience, already answered, consent.
        assertEquals(7, p.done)
        assertEquals(9, p.total)
        assertEquals(listOf("Resume", "Which areas?", "Not on this page at all"), p.yourself)
    }

    @Test
    fun anOptionNotOnThePageIsTheUsers() {
        val p = plan(listOf(label("Q?"), radio("A"), radio("B")), listOf(Field("Q?", "radio", "C", listOf("A", "B", "C"))))
        assertEquals(emptyList<Action>(), p.actions)
        assertEquals(listOf("Q?"), p.yourself)
    }

    @Test
    fun aMissedQuestionLendsNoInputToTheOneBefore() {
        // "Country" is a list (no input); "Why us?" is worded otherwise on the page: its textarea is not Country's.
        val items = listOf(label("Country"), Item("android.widget.Spinner", "Select...", clickable = true), label("Why"), label("do you want to join?"), input())
        val p = plan(items, listOf(Field("Country", "text", "Portugal"), Field("Why us?", "textarea", "Because")))
        assertEquals(emptyList<Action>(), p.actions)
    }

    @Test
    fun aTextFieldAnsweredWithABooleanIsLeftAsItIs() = assertEquals(emptyList<Action>(), plan(listOf(label("Q"), input()), listOf(Field("Q", "text", true))).actions)

    @Test
    fun aFormIsThePagesOnlyWhenMostOfItsQuestionsAreThere() {
        val mine = listOf(Field("Name", "text", "x"), Field("Email", "email", "y"), Field("Why Paymentology?", "textarea", "z"))
        val other = listOf(Field("Name", "text", "x"), Field("Why Acme?", "textarea", "z"), Field("Acme salary?", "text", "z"))
        val items = listOf(label("Name"), input(), label("Email"), input(), label("Why Paymentology?"), input())
        assertEquals(true, covers(items, mine))
        assertEquals(false, covers(items, other))
    }

    @Test
    fun normalizesAsTheExtension() = assertEquals("cafe s pay", norm("Café's  PAY!"))
}
