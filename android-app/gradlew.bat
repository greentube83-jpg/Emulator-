@rem Gradle wrapper launcher for the Emulator project (Windows).
@echo off
setlocal

set APP_HOME=%~dp0
set CLASSPATH=%APP_HOME%gradle\wrapper\gradle-wrapper.jar

if defined JAVA_HOME (
    set "JAVACMD=%JAVA_HOME%\bin\java.exe"
    if not exist "%JAVACMD%" (
        echo ERROR: JAVA_HOME is set to an invalid directory: %JAVA_HOME% 1>&2
        exit /b 1
    )
) else (
    set "JAVACMD=java.exe"
    where "%JAVACMD%" >nul 2>nul
    if errorlevel 1 (
        echo ERROR: JAVA_HOME is not set and no java command could be found in PATH. 1>&2
        exit /b 1
    )
)

"%JAVACMD%" -Dorg.gradle.appname=gradlew -classpath "%CLASSPATH%" org.gradle.wrapper.GradleWrapperMain %*
endlocal
