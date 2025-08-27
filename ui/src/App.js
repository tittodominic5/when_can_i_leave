"use client"

import { useCallback, useEffect, useState } from "react"

function App() {
  const [entries, setEntries] = useState([])
  const [todayEntry, setTodayEntry] = useState(null)
  const [leaveTime, setLeaveTime] = useState("")
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState(null)
  const [currentUrl, setCurrentUrl] = useState("")

  // Parse time string like "8h 31m" or "31m" to minutes
  const parseTimeToMinutes = useCallback((timeStr) => {
    if (!timeStr || timeStr === "0m" || timeStr === "-") return 0

    const hourMatch = timeStr.match(/(\d+)h/)
    const minuteMatch = timeStr.match(/(\d+)m/)

    const hours = hourMatch ? Number.parseInt(hourMatch[1]) : 0
    const minutes = minuteMatch ? Number.parseInt(minuteMatch[1]) : 0

    return hours * 60 + minutes
  }, [])

  // Format minutes back to readable time
  const formatMinutesToTime = useCallback((totalMinutes) => {
    const hours = Math.floor(totalMinutes / 60)
    const minutes = totalMinutes % 60
    return `${hours}h ${minutes}m`
  }, [])

  // Parse time string like "10:03 AM" to minutes since midnight
  const parseClockTime = useCallback((timeStr) => {
    if (!timeStr || timeStr === "-") return 0

    const [time, period] = timeStr.split(" ")
    const [hours, minutes] = time.split(":").map(Number)

    let hour24 = hours
    if (period === "PM" && hours !== 12) hour24 += 12
    if (period === "AM" && hours === 12) hour24 = 0

    return hour24 * 60 + minutes
  }, [])

  // Format minutes since midnight to clock time
  const formatClockTime = useCallback((totalMinutes) => {
    const hours = Math.floor(totalMinutes / 60)
    const minutes = totalMinutes % 60

    const hour12 = hours === 0 ? 12 : hours > 12 ? hours - 12 : hours
    const period = hours >= 12 ? "PM" : "AM"

    return `${hour12}:${minutes.toString().padStart(2, "0")} ${period}`
  }, [])

  // Calculate when user can leave (8 hours + breaks)
  const calculateLeaveTime = useCallback(
    (entry) => {
      if (!entry.clockIn || entry.clockIn === "-") return "Not clocked in"

      const clockInMinutes = parseClockTime(entry.clockIn)
      const breakMinutes = parseTimeToMinutes(entry.breakTime)
      const requiredWorkMinutes = 8 * 60 // 8 hours

      const leaveTimeMinutes = clockInMinutes + requiredWorkMinutes + breakMinutes

      return formatClockTime(leaveTimeMinutes)
    },
    [parseClockTime, parseTimeToMinutes, formatClockTime],
  )

  // Check if URL is the correct attendance page
  const isCorrectAttendancePage = useCallback((url) => {
    return url.includes("nashub.newagesysindia.com/time-tracker/my-attendance")
  }, [])

  // Check if URL is NAS Hub but wrong page
  const isWrongNasHubPage = useCallback((url) => {
    return url.includes("nashub.newagesysindia.com") && !url.includes("/time-tracker/my-attendance")
  }, [])

  // Extract data from active tab using Chrome extension APIs
  const extractDataFromActiveTab = useCallback(async () => {
    setIsLoading(true)
    setError(null)

    try {
      // Check if we're in a Chrome extension context
      if (typeof window !== "undefined" && window.chrome && window.chrome.tabs) {
        // Get the active tab
        const [activeTab] = await window.chrome.tabs.query({ active: true, currentWindow: true })

        if (!activeTab) {
          throw new Error("No active tab found")
        }

        console.log("Active tab:", activeTab)
        setCurrentUrl(activeTab.url || "")

        // Check if we're on the correct page
        if (!isCorrectAttendancePage(activeTab.url || "")) {
          if (isWrongNasHubPage(activeTab.url || "")) {
            throw new Error("WRONG_NAS_PAGE")
          } else {
            throw new Error("NOT_NAS_HUB")
          }
        }

        // Set up message listener BEFORE injecting the script
        return new Promise((resolve, reject) => {
          const messageListener = (message, sender, sendResponse) => {
            console.log("Received message:", message, "from sender:", sender)

            // Remove the tab ID check to be more permissive
            if (message && (message.success || message.error)) {
              window.chrome.runtime.onMessage.removeListener(messageListener)

              if (message.error) {
                reject(new Error(message.error))
              } else if (message.success) {
                resolve(message.data)
              } else {
                reject(new Error("Unknown response from content script"))
              }
            }
          }

          window.chrome.runtime.onMessage.addListener(messageListener)

          // Set a timeout to avoid hanging
          const timeoutId = setTimeout(() => {
            window.chrome.runtime.onMessage.removeListener(messageListener)
            reject(new Error("Timeout waiting for data extraction"))
          }, 10000) // Increased timeout to 10 seconds

          // Inject and execute the content script
          window.chrome.scripting
            .executeScript({
              target: { tabId: activeTab.id },
              files: ["ui/build/content-script.js"],
            })
            .then(() => {
              console.log("Content script injected successfully")
            })
            .catch((error) => {
              clearTimeout(timeoutId)
              window.chrome.runtime.onMessage.removeListener(messageListener)
              reject(new Error(`Failed to inject content script: ${error.message}`))
            })
        })
      } else {
        throw new Error("Chrome extension APIs not available - running in development mode")
      }
    } catch (error) {
      console.error("Error extracting data:", error)
      throw error
    }
  }, [isCorrectAttendancePage, isWrongNasHubPage])

  // Process the extracted data
  const processExtractedData = useCallback(async () => {
    try {
      const extractedEntry = await extractDataFromActiveTab()

      setEntries([extractedEntry])
      setTodayEntry(extractedEntry)

      const calculatedLeaveTime = calculateLeaveTime(extractedEntry)
      setLeaveTime(calculatedLeaveTime)
    } catch (error) {
      console.error("Failed to extract timesheet data:", error)
      setError(error.message)

      // Don't set fallback data when there's an error - let the error state handle it
      setEntries([])
      setTodayEntry(null)
      setLeaveTime("")
    } finally {
      setIsLoading(false)
    }
  }, [extractDataFromActiveTab, calculateLeaveTime])

  // Handle redirect to timesheet page
  const handleRedirectToTimesheet = useCallback(async () => {
    if (typeof window !== "undefined" && window.chrome && window.chrome.tabs) {
      try {
        await window.chrome.tabs.create({
          url: "https://nashub.newagesysindia.com/time-tracker/my-attendance",
          active: true,
        })
        // Close the popup after redirecting
        window.close()
      } catch (error) {
        console.error("Failed to redirect:", error)
        // Fallback: open in current tab
        window.open("https://nashub.newagesysindia.com/time-tracker/my-attendance", "_blank")
      }
    } else {
      // Fallback for development
      window.open("https://nashub.newagesysindia.com/time-tracker/my-attendance", "_blank")
    }
  }, [])

  // Handle redirect to correct page in same tab
  const handleRedirectCurrentTab = useCallback(async () => {
    if (typeof window !== "undefined" && window.chrome && window.chrome.tabs) {
      try {
        const [activeTab] = await window.chrome.tabs.query({ active: true, currentWindow: true })
        if (activeTab) {
          await window.chrome.tabs.update(activeTab.id, {
            url: "https://nashub.newagesysindia.com/time-tracker/my-attendance",
          })
          // Close the popup after redirecting
          window.close()
        }
      } catch (error) {
        console.error("Failed to redirect current tab:", error)
        handleRedirectToTimesheet()
      }
    } else {
      handleRedirectToTimesheet()
    }
  }, [handleRedirectToTimesheet])

  useEffect(() => {
    processExtractedData()
  }, [processExtractedData])

  const handleRefresh = () => {
    processExtractedData()
  }

  // Get error message based on error type
  const getErrorMessage = () => {
    if (error === "WRONG_NAS_PAGE") {
      return {
        title: "Wrong NAS Hub Page",
        message:
          "You're on NAS Hub but not on the attendance page. Please navigate to the My Attendance page to use this extension.",
        action: "Go to My Attendance",
        handler: handleRedirectCurrentTab,
      }
    } else if (error === "NOT_NAS_HUB") {
      return {
        title: "Not on NAS Hub",
        message:
          "This extension only works on the NAS Hub timesheet page. Please navigate to NAS Hub My Attendance page.",
        action: "Open NAS Hub Attendance",
        handler: handleRedirectToTimesheet,
      }
    } else {
      return {
        title: "Unable to Extract Data",
        message:
          "Failed to extract timesheet data from the current page. Make sure you're on the correct NAS Hub attendance page.",
        action: "Go to NAS Hub Attendance",
        handler: handleRedirectToTimesheet,
      }
    }
  }

  if (isLoading) {
    return (
      <div className="w-[480px] h-[320px] bg-gradient-to-br from-slate-900 via-gray-900 to-zinc-900 flex items-center justify-center">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-10 h-10 border-4 border-emerald-400 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-sm text-gray-300 font-medium">Checking page and extracting data...</p>
        </div>
      </div>
    )
  }

  const errorInfo = error ? getErrorMessage() : null

  return (
    <div className="w-[480px] min-h-[400px] bg-gradient-to-br from-slate-900 via-gray-900 to-zinc-900">
      <div className="bg-gray-900/95 backdrop-blur-sm border border-gray-700/50 shadow-2xl">
        <div className="p-8">
          {/* Header */}
          <div className="flex items-center justify-between mb-8">
            <div className="flex items-center">
              <div className="w-12 h-12 mr-4 bg-gradient-to-r from-emerald-500 via-teal-500 to-blue-500 rounded-2xl flex items-center justify-center shadow-lg">
                <span className="text-white font-bold text-xl">⏰</span>
              </div>
              <div>
                <h1 className="text-2xl font-bold text-white">When Can I Leave?</h1>
                <p className="text-sm text-gray-400">Track your work schedule</p>
              </div>
            </div>
            <button
              onClick={handleRefresh}
              className="px-4 py-2 bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-medium rounded-xl shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 text-sm"
            >
              Refresh
            </button>
          </div>

          {/* Error/Warning Message */}
          {error && errorInfo && (
            <div className="bg-red-950/50 border border-red-800/50 rounded-2xl p-6 mb-6 shadow-sm">
              <div className="flex items-start space-x-4">
                <div className="flex-shrink-0">
                  <span className="text-red-400 text-2xl">⚠️</span>
                </div>
                <div className="flex-1">
                  <h3 className="text-red-300 font-bold text-lg mb-2">{errorInfo.title}</h3>
                  <p className="text-red-200 text-sm mb-4">{errorInfo.message}</p>

                  {currentUrl && (
                    <div className="mb-4 p-3 bg-red-900/30 rounded-lg border border-red-800/30">
                      <p className="text-xs text-red-200">
                        <strong>Current page:</strong> {currentUrl}
                      </p>
                      <p className="text-xs text-red-200 mt-1">
                        <strong>Required page:</strong> nashub.newagesysindia.com/time-tracker/my-attendance
                      </p>
                    </div>
                  )}

                  <div className="space-y-3">
                    <button
                      onClick={errorInfo.handler}
                      className="w-full px-4 py-3 bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-semibold rounded-xl shadow-lg hover:shadow-xl hover:scale-[1.02] transition-all duration-200 flex items-center justify-center space-x-2"
                    >
                      <span>🔗</span>
                      <span>{errorInfo.action}</span>
                    </button>
                    <button
                      onClick={handleRefresh}
                      className="w-full px-4 py-2 bg-gray-800 text-gray-200 font-medium rounded-xl hover:bg-gray-700 transition-all duration-200"
                    >
                      Try Again
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {todayEntry ? (
            <div className="space-y-6">
              {/* Today's Schedule Card */}
              <div className="bg-gradient-to-r from-teal-950/60 to-blue-950/60 border border-teal-800/40 rounded-2xl p-6 shadow-sm">
                <h2 className="text-lg font-bold text-white mb-4 flex items-center">
                  <span className="w-2 h-2 bg-teal-400 rounded-full mr-3"></span>
                  Today's Schedule
                </h2>
                <div className="grid grid-cols-2 gap-6">
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-gray-400 uppercase tracking-wide">Clock In</p>
                    <p className="text-lg font-bold text-teal-300">{todayEntry.clockIn}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-gray-400 uppercase tracking-wide">Status</p>
                    <p className="text-lg font-bold text-emerald-300">
                      {todayEntry.clockOut === "-" ? "Working" : `Left at ${todayEntry.clockOut}`}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-gray-400 uppercase tracking-wide">Break Time</p>
                    <p className="text-lg font-bold text-blue-300">{todayEntry.breakTime}</p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-gray-400 uppercase tracking-wide">Hours Worked</p>
                    <p className="text-lg font-bold text-cyan-300">{todayEntry.totalDuration}</p>
                  </div>
                </div>
              </div>

              {/* Leave Time Card */}
              <div className="bg-gradient-to-r from-emerald-950/60 to-green-950/60 border border-emerald-800/40 rounded-2xl p-8 text-center shadow-sm">
                <div className="mb-4">
                  <p className="text-sm font-medium text-gray-300 mb-2">You can leave at</p>
                  <div className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-green-400 to-teal-400">
                    {leaveTime}
                  </div>
                </div>
                <div className="flex items-center justify-center space-x-2 text-xs text-gray-400">
                  <span className="w-1 h-1 bg-gray-500 rounded-full"></span>
                  <span>Based on 8-hour workday + breaks</span>
                  <span className="w-1 h-1 bg-gray-500 rounded-full"></span>
                </div>
                {todayEntry.isHybrid && (
                  <div className="mt-4 inline-flex items-center px-3 py-1 bg-green-950/60 text-green-300 rounded-full text-xs font-medium border border-green-800/40">
                    🏡 Hybrid Work
                  </div>
                )}
              </div>
            </div>
          ) : !error ? (
            <div className="text-center py-12">
              <div className="w-16 h-16 mx-auto mb-4 bg-gray-800 rounded-2xl flex items-center justify-center">
                <span className="text-2xl">📊</span>
              </div>
              <div className="text-gray-400 mb-6 font-medium">No timesheet data found for today</div>
              <button
                onClick={handleRefresh}
                className="px-6 py-3 bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-semibold rounded-xl shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200"
              >
                Refresh Data
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export default App