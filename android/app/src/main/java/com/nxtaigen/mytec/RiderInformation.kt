package com.nxtaigen.mytec

import android.content.Intent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Info
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import org.json.JSONObject

internal class RiderInformation(data: JSONObject) {
    class Document(data: JSONObject) {
        class Part(value: JSONObject) {
            val title = value.getString("title")
            val body = value.getString("body")
            val links = value.list("links").map { it.getString("label") to it.getString("url") }
        }

        val title = data.getString("title")
        val sections = data.list("sections").map(::Part)
    }

    val updated = data.getString("updated")
    val privacy = Document(data.getJSONObject("privacy"))
    val legal = Document(data.getJSONObject("legal"))
    private val links = data.getJSONObject("links")
    val coffee = links.getString("coffee")
    val contact = links.getString("contact")
    val support = links.getString("support")
    val rights = links.getString("rights")
}

@Composable
private fun MailAction(model: NativeDashboard, label: String, link: String, help: Boolean = false) {
    val address = link.substringAfter("mailto:").substringBefore('?')
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        onClick = { model.activity.open(Intent(Intent.ACTION_SENDTO, link.toUri())) },
    ) {
        Row(
            Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(
                if (help) Icons.Default.Info else Icons.Default.Email,
                null,
                tint = MaterialTheme.colorScheme.primary,
            )
            Column(Modifier.weight(1f)) {
                Text(label, style = MaterialTheme.typography.titleMedium)
                SelectionContainer {
                    Text(
                        address,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
            }
            Symbol(
                R.drawable.ht_arrow_up_right,
                size = 18,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
internal fun ContactPanel(model: NativeDashboard) {
    val info = model.guide.information[model.language] ?: return
    Section(tr("Contact et assistance"))
    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
        MailAction(model, tr("Nous écrire"), info.contact)
        MailAction(model, tr("Demander de l’aide"), info.support, help = true)
    }
    Caption(
        tr(
            "Rien n’est envoyé avant ta confirmation dans ta messagerie. Évite les adresses privées et les captures qui montrent ta position.",
        ),
    )
    Surface(
        onClick = { model.activity.open(Intent(Intent.ACTION_VIEW, info.coffee.toUri())) },
        color = if (usesNightPalette()) Color(0xFF3D3213) else Color(0xFFFFF5CD),
        contentColor = if (usesNightPalette()) Color(0xFFFFF5CD) else Color(0xFF29230A),
        shape = MaterialTheme.shapes.large,
    ) {
        Row(
            Modifier.fillMaxWidth().padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(shape = MaterialTheme.shapes.medium, color = Color(0xFFFFDD00)) {
                Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) {
                    Symbol(R.drawable.ht_coffee, size = 24, tint = Ink)
                }
            }
            Column(Modifier.weight(1f)) {
                Text(tr("Soutenir Haltigo"), style = MaterialTheme.typography.titleMedium)
                Text("Buy Me a Coffee", style = MaterialTheme.typography.bodyMedium)
            }
            Symbol(R.drawable.ht_arrow_up_right, size = 18)
        }
    }
    NoticeLinks(model)
}

@Composable
internal fun NoticeLinks(model: NativeDashboard) {
    val info = model.guide.information[model.language] ?: return
    var reading by remember(info) { mutableStateOf<RiderInformation.Document?>(null) }
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        ListRow(
            info.privacy.title,
            icon = R.drawable.ht_shield_check,
            shape = rowShape(0, 2),
            onClick = { reading = info.privacy },
        )
        ListRow(
            info.legal.title,
            icon = R.drawable.ht_book_open,
            shape = rowShape(1, 2),
            onClick = { reading = info.legal },
        )
    }
    reading?.let { document ->
        PassengerAlert(
            onDismissRequest = { reading = null },
            title = { Text(document.title) },
            text = {
                Column(
                    Modifier.fillMaxWidth().verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(13.dp),
                ) {
                    Caption(info.updated)
                    document.sections.forEachIndexed { index, part ->
                        Text(
                            part.title,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        SelectionContainer {
                            Text(part.body, style = MaterialTheme.typography.bodyLarge)
                        }
                        part.links.forEach { (name, url) ->
                            TextButton(
                                onClick = {
                                    model.activity.open(Intent(Intent.ACTION_VIEW, url.toUri()))
                                },
                            ) {
                                Text(name)
                            }
                        }
                        if (index == 0) {
                            MailAction(model, tr("Exercer mes droits"), info.rights)
                            MailAction(model, tr("Demander de l’aide"), info.support, help = true)
                        }
                        HorizontalDivider()
                    }
                }
            },
            confirmButton = { TextButton(onClick = { reading = null }) { Text(tr("Fermer")) } },
        )
    }
}
