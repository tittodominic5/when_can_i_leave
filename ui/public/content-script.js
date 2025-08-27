// Wrap everything in an IIFE to avoid variable conflicts on re-injection
; (() => {
    // Content script to extract timesheet data from the active tab
    function extractTimesheetData() {
        console.log("Content script started - looking for timesheet data...")

        try {
            // Look for the first row in the timesheet table
            const firstRow = document.querySelector("tr[mat-row]")
            console.log("First row found:", firstRow)

            if (!firstRow) {
                console.log("No timesheet table found - trying alternative selectors...")

                // Try alternative selectors
                const altRow =
                    document.querySelector("table tr:nth-child(2)") ||
                    document.querySelector(".timesheet-row") ||
                    document.querySelector("[data-testid*='row']")

                if (!altRow) {
                    return { error: "No timesheet table found" }
                }

                console.log("Alternative row found:", altRow)
                // Use altRow instead of firstRow for the rest
            }

            const cells = firstRow.querySelectorAll("td[mat-cell]") || firstRow.querySelectorAll("td")
            console.log("Cells found:", cells.length, cells)

            if (cells.length < 7) {
                return { error: `Incomplete timesheet data - found ${cells.length} cells, need at least 7` }
            }

            const entry = {
                date: cells[0]?.textContent?.trim() || "",
                breakTime: cells[1]?.textContent?.trim() || "",
                duration: cells[2]?.textContent?.trim() || "",
                clockIn: cells[3]?.textContent?.trim() || "",
                clockOut: cells[4]?.textContent?.trim() || "",
                exception: cells[5]?.textContent?.trim() || "",
                totalDuration: cells[6]?.textContent?.trim() || "",
                isHybrid: !!firstRow.querySelector('img[alt="Hybrid"]'),
            }

            console.log("Extracted entry:", entry)
            return { success: true, data: entry }
        } catch (error) {
            console.error("Content script error:", error)
            return { error: `Failed to extract data: ${error.message}` }
        }
    }

    // Send the extracted data back to the popup
    console.log("Content script executing...")
    const result = extractTimesheetData()
    console.log("Content script result:", result)

    // Use chrome directly - it's globally available in Chrome extensions
    const chrome = window.chrome // Declare the chrome variable
    if (typeof chrome !== "undefined" && chrome.runtime) {
        try {
            chrome.runtime.sendMessage(result)
            console.log("Message sent successfully")
        } catch (error) {
            console.error("Failed to send message:", error)
        }
    } else {
        console.log("Chrome runtime not available")
    }
})()
